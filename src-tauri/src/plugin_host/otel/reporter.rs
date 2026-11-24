use super::{ReporterOptions,transport::{Transport,Cancellation}};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use opentelemetry::{logs::{Logger,LoggerProvider,LogRecord,AnyValue,Severity},InstrumentationScope,KeyValue};
use opentelemetry_sdk::{logs::{SdkLogRecord,SdkLoggerProvider,SdkLogger,LogBatch,LogExporter},Resource};
use opentelemetry_otlp::{WithExportConfig,WithHttpConfig};
use serde::Serialize;
use serde_json::Value;
use std::{collections::VecDeque,sync::{Arc,Weak,Mutex,Condvar,atomic::{AtomicBool,Ordering}},time::{Duration,Instant,SystemTime}};
struct Entry {record:SdkLogRecord,bytes:usize,sequence:u64}
#[derive(Clone,Default,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ReporterStatus {pub accepted:u64,pub exported:u64,pub dropped:u64,pub failures:u64,pub queued_records:usize,pub queued_bytes:usize,pub closed:bool}
struct State {queue:VecDeque<Entry>,active:usize,bytes:usize,accepting:bool,flush:bool,completed:u64,status:ReporterStatus}
struct Shared {state:Mutex<State>,wake:Condvar,cancel:Arc<Cancellation>}
pub(crate) struct Reporter {shared:Arc<Shared>,logger:SdkLogger,_provider:SdkLoggerProvider,scope:InstrumentationScope,resource:Resource,options:ReporterOptions,lease:Weak<AtomicBool>,event:bool}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"OTel channel unavailable")}
fn encoded_size(record:&SdkLogRecord,scope:&InstrumentationScope,resource:&Resource)->Result<usize>{
    use opentelemetry_proto::{tonic::collector::logs::v1::ExportLogsServiceRequest,transform::{logs::tonic::group_logs_by_resource_and_scope,common::tonic::ResourceAttributesWithSchema}};
    let records=[(record,scope)];let batch=LogBatch::new(&records);let resource:ResourceAttributesWithSchema=resource.into();
    let request=ExportLogsServiceRequest{resource_logs:group_logs_by_resource_and_scope(&batch,&resource)};
    serde_json::to_vec_pretty(&request).map(|bytes|bytes.len()).map_err(|_|unavailable())
}
impl Reporter {
    pub(super) fn create(options:ReporterOptions,lease:Weak<AtomicBool>,event:bool)->Result<Arc<Self>>{
        options.validate()?;if !live(&lease){return Err(unavailable());}
        let attributes=options.resource.iter().map(|(key,value)|KeyValue::new(key.clone(),match value{Value::Bool(value)=>(*value).into(),Value::Number(value)=>value.as_i64().map(opentelemetry::Value::I64).unwrap_or_else(||opentelemetry::Value::F64(value.as_f64().unwrap())),Value::String(value)=>value.clone().into(),_=>unreachable!()}));
        let resource=Resource::builder_empty().with_attributes(attributes).build();let scope=InstrumentationScope::builder(options.scope.clone()).with_version(options.scope_version.clone()).build();
        let provider=SdkLoggerProvider::builder().with_resource(resource.clone()).build();let logger=provider.logger_with_scope(scope.clone());
        let shared=Arc::new(Shared{state:Mutex::new(State{queue:VecDeque::new(),active:0,bytes:0,accepting:true,flush:false,completed:0,status:ReporterStatus::default()}),wake:Condvar::new(),cancel:Arc::default()});
        let client=Transport::new(options.clone(),Arc::clone(&shared.cancel),lease.clone()).map_err(|_|unavailable())?;
        let mut exporter=opentelemetry_otlp::LogExporter::builder().with_http().with_endpoint(options.endpoint.clone()).with_protocol(opentelemetry_otlp::Protocol::HttpJson).with_timeout(Duration::from_millis(options.timeout_ms)).with_compression(opentelemetry_otlp::Compression::Gzip).with_http_client(client).build().map_err(|_|unavailable())?;
        exporter.set_resource(&resource);
        let worker_shared=Arc::clone(&shared);let worker_options=options.clone();let worker_scope=scope.clone();let worker_lease=lease.clone();
        std::thread::Builder::new().name("mono-otel-channel".into()).spawn(move||worker(worker_shared,worker_options,worker_scope,worker_lease,exporter)).map_err(|_|unavailable())?;
        Ok(Arc::new(Self{shared,logger,_provider:provider,scope,resource,options,lease,event}))
    }
    pub(crate) fn emit(&self,value:&Value)->bool{
        let mut record=self.logger.create_log_record();record.set_event_name(if self.event{"product-event"}else{"application-log"});
        let severity=match value["severity"].as_str(){Some("debug")=>Severity::Debug,Some("warn")=>Severity::Warn,Some("error")=>Severity::Error,_=>Severity::Info};record.set_severity_number(severity);
        let time=value["timestamp"].as_str().and_then(|value|chrono::DateTime::parse_from_rfc3339(value).ok()).map(|value|SystemTime::from(value.with_timezone(&chrono::Utc))).unwrap_or_else(SystemTime::now);
        record.set_timestamp(time);record.set_observed_timestamp(SystemTime::now());record.set_body(AnyValue::String(value.to_string().into()));
        if let Some(id)=value["recordId"].as_str(){record.add_attribute("record.id",id.to_string());}
        let bytes=encoded_size(&record,&self.scope,&self.resource).unwrap_or(usize::MAX);
        let mut state=self.shared.state.lock().unwrap();
        if !state.accepting || !live(&self.lease) || bytes>self.options.max_record_bytes || state.queue.len()+state.active>=self.options.max_records || state.bytes.saturating_add(bytes)>self.options.max_bytes {
            state.status.dropped+=1;drop(state);diagnostic(&self.options,"record-rejected");return false;
        }
        state.status.accepted+=1;let sequence=state.status.accepted;state.bytes+=bytes;state.queue.push_back(Entry{record,bytes,sequence});self.shared.wake.notify_all();true
    }
    pub(crate) fn status(&self)->ReporterStatus{let state=self.shared.state.lock().unwrap();let mut status=state.status.clone();status.queued_records=state.queue.len()+state.active;status.queued_bytes=state.bytes;status}
    pub(crate) fn flush(&self,timeout:Duration)->bool{
        let deadline=Instant::now()+timeout;let mut state=self.shared.state.lock().unwrap();let target=state.status.accepted;state.flush=true;self.shared.wake.notify_all();
        while state.completed<target && !state.status.closed{let remaining=deadline.saturating_duration_since(Instant::now());if remaining.is_zero(){return false;}state=self.shared.wake.wait_timeout(state,remaining).unwrap().0;}
        state.completed>=target
    }
    pub(crate) fn shutdown(&self,timeout:Duration)->bool{
        self.shared.state.lock().unwrap().accepting=false;let result=self.flush(timeout);self.abort();result
    }
    pub(crate) fn abort(&self){self.shared.cancel.stop();let mut state=self.shared.state.lock().unwrap();state.accepting=false;let dropped=state.queue.len() as u64;state.status.dropped+=dropped;state.queue.clear();state.bytes=0;self.shared.wake.notify_all();}
}
impl Drop for Reporter{fn drop(&mut self){self.abort();}}
fn live(lease:&Weak<AtomicBool>)->bool{lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))}
fn diagnostic(options:&ReporterOptions,code:&str){let _=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||(options.on_diagnostic)(code)));}
fn worker(shared:Arc<Shared>,options:ReporterOptions,scope:InstrumentationScope,lease:Weak<AtomicBool>,exporter:opentelemetry_otlp::LogExporter){
    let mut next=Instant::now()+Duration::from_millis(options.scheduled_delay_ms);
    loop{
        let mut state=shared.state.lock().unwrap();
        if shared.cancel.stopped.load(Ordering::Acquire) || !live(&lease){state.status.dropped+=state.queue.len() as u64;state.queue.clear();state.bytes=0;state.accepting=false;state.status.closed=true;shared.cancel.stop();shared.wake.notify_all();break;}
        let due=state.flush || state.queue.len()>=options.max_batch_records || state.bytes>=options.max_batch_bytes || Instant::now()>=next;
        if state.queue.is_empty() || !due {
            let delay=if state.queue.is_empty(){Duration::from_millis(250)}else{next.saturating_duration_since(Instant::now()).min(Duration::from_millis(250))};
            let _state=shared.wake.wait_timeout(state,delay).unwrap();continue;
        }
        let mut batch=Vec::new();let mut bytes=0;
        while state.queue.front().is_some_and(|entry|batch.len()<options.max_batch_records && bytes+entry.bytes<=options.max_batch_bytes){let entry=state.queue.pop_front().unwrap();bytes+=entry.bytes;batch.push(entry);}
        state.active=batch.len();drop(state);
        let borrowed:Vec<_>=batch.iter().map(|entry|(&entry.record,&scope)).collect();
        let result=futures_executor::block_on(exporter.export(LogBatch::new(&borrowed)));
        let mut state=shared.state.lock().unwrap();state.bytes=state.bytes.saturating_sub(bytes);state.active=0;state.completed=batch.last().unwrap().sequence;
        if result.is_ok(){state.status.exported+=batch.len() as u64;}else{state.status.failures+=batch.len() as u64;}
        if state.queue.is_empty(){state.flush=false;}shared.wake.notify_all();drop(state);
        if result.is_err(){diagnostic(&options,"export-failed");}next=Instant::now()+Duration::from_millis(options.scheduled_delay_ms);
    }
    let _=exporter.shutdown_with_timeout(Duration::from_millis(options.timeout_ms));
}
