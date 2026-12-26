//! Shared wire protocol. Local requests use the same Remote envelope as Mono.
use serde::{Deserialize, Serialize};
use serde_json::Value;
pub const API_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub api_version: u32,
    pub request_id: String,
    pub method: String,
    pub params: Value,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Response {
    pub request_id: String,
    pub result: Result<Value, RemoteError>,
}
mod error;
pub use error::{ErrorCode, RemoteError};

#[cfg(all(windows, any(test, feature = "client", feature = "server")))]
pub mod pipe;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn remote_envelope_round_trip() {
        let value = json!({"apiVersion":2,"requestId":"fixture","method":"services.call","params":{"serviceId":"mono.playback-host-service","method":"pause","params":{}}});
        let request: Request = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(request.api_version, API_VERSION);
        assert_eq!(serde_json::to_value(request).unwrap(), value);
        assert!(serde_json::from_value::<Request>(json!({"version":1,"id":"fixture","command":{"command":"pause"}})).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn reverse_platform_error_round_trips_named_pipe(){
        use desktop::{Client,Server};
        let sid=pipe::user_sid().unwrap();
        let name=format!("{}-platform-error-test-{}",pipe::address(&sid,None),std::process::id());
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        runtime.block_on(async{
            let mut server=pipe::server::listen(&name,&sid,true).unwrap();
            let mut client=pipe::client::connect(&name).await.unwrap();server.connect().await.unwrap();
            pipe::write_desktop(&mut server,&Server::PlatformCall{id:"fixture".into(),method:"desktop.window.resize".into(),params:json!({})}).await.unwrap();
            let Server::PlatformCall{id,..}=pipe::read_desktop::<Server>(&mut client).await.unwrap() else{panic!("Expected reverse call")};
            pipe::write_desktop(&mut client,&Client::PlatformResult{id,result:Err(RemoteError{code:ErrorCode::InvalidArgument,message:"Invalid desktop window parameters".into(),details:Some(json!({"width":0}))})}).await.unwrap();
            let Client::PlatformResult{id,result}=pipe::read_desktop::<Client>(&mut server).await.unwrap() else{panic!("Expected platform result")};
            let error=result.unwrap_err();assert_eq!(id,"fixture");assert_eq!(error.code,ErrorCode::InvalidArgument);assert_eq!(error.message,"Invalid desktop window parameters");assert_eq!(error.details,Some(json!({"width":0})));
        });
        assert!(serde_json::from_value::<desktop::Client>(json!({"kind":"platformResult","id":"fixture","result":{"Err":"legacy string"}})).is_err());
        let result=Server::Result{id:"fixture".into(),result:Err(RemoteError::new(ErrorCode::ServiceUnavailable,"Disconnected"))};
        let wire=serde_json::to_value(result).unwrap();
        assert_eq!(wire["result"]["Err"]["code"],"SERVICE_UNAVAILABLE");
        assert!(serde_json::from_value::<Server>(json!({"kind":"result","id":"fixture","result":{"Err":{"code":"ServiceUnavailable","message":"Disconnected"}}})).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn windows_data_directory_spelling_never_changes_ipc_address() {
        use std::path::PathBuf;
        let root = std::env::current_dir().unwrap();
        let forward = PathBuf::from(root.to_string_lossy().replace('\\', "/"));
        let canonical = root.canonicalize().unwrap();
        let key = pipe::address("fixture-sid", Some(&root));
        assert_eq!(key, pipe::address("fixture-sid", Some(&forward)));
        assert_eq!(key, pipe::address("fixture-sid", Some(&canonical)));
        assert_eq!(key, pipe::address("fixture-sid", Some(&root.join("."))));
    }
    #[cfg(windows)]
    #[test]
    fn named_pipe_round_trip_and_isolated_address() {
        let sid=pipe::user_sid().unwrap();
        let name=format!("{}-test-{}",pipe::address(&sid,None),std::process::id());
        let test=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        test.block_on(async {
            let mut server=pipe::server::listen(&name,&sid,true).unwrap();
            let mut client=pipe::client::connect(&name).await.unwrap();
            server.connect().await.unwrap();
            let request=Request{api_version:API_VERSION,request_id:"fixture".into(),method:"host.status".into(),params:json!({})};
            pipe::write(&mut client,&request).await.unwrap();
            let received:Request=pipe::read(&mut server).await.unwrap();
            assert_eq!(received.method,"host.status");
            pipe::write(&mut server,&Response{request_id:received.request_id,result:Ok(json!({"running":true}))}).await.unwrap();
            let response:Response=pipe::read(&mut client).await.unwrap();
            assert_eq!(response.result.unwrap()["running"],true);
        });
        assert_ne!(pipe::address(&sid,None),pipe::address(&sid,Some(std::path::Path::new("fixture-data"))));
    }
}

pub mod desktop {
    use super::{RemoteError,Request};
    use serde::{Deserialize,Serialize};use serde_json::Value;
    pub const VERSION:u32=5;
    #[derive(Debug,Clone,PartialEq,Deserialize,Serialize)]
    #[serde(rename_all="camelCase",deny_unknown_fields)]
    pub struct ProviderRegistration { pub manifest:Value,pub contract:Value }
    #[derive(Debug,Clone,Copy,PartialEq,Eq,Deserialize,Serialize)]
    #[serde(rename_all="kebab-case")]
    pub enum WindowScope { Application, Desktop, Tray, Resource }
    #[derive(Debug,Clone,PartialEq,Eq,Deserialize,Serialize)]
    #[serde(rename_all="camelCase",deny_unknown_fields)]
    pub struct Window { pub id:String,pub label:String,pub scope:WindowScope }
    #[derive(Deserialize,Serialize)]#[serde(tag="kind",rename_all="camelCase",deny_unknown_fields)]
    pub enum Client { Connect{version:u32,providers:Vec<ProviderRegistration>}, RegisterWindow{window:Window}, UnregisterWindow{window:Window}, Request{id:String,window:Window,operation:String,params:Value}, ProviderRequest{id:String,plugin_id:String,request:Request}, ProviderEvent{plugin_id:String,service_id:String,topic:String,data:Value}, PlatformResult{id:String,result:Result<Value,RemoteError>}, Notify{event:String,payload:Value} }
    #[derive(Deserialize,Serialize)]#[serde(tag="kind",rename_all="camelCase",deny_unknown_fields)]
    pub enum Server { Connected{version:u32}, Result{id:String,result:Result<Value,RemoteError>}, PlatformCall{id:String,method:String,params:Value}, ProviderCall{id:String,plugin_id:String,service_id:String,method:String,consumer_id:String,params:Value}, Event{label:Option<String>,event:String,payload:Value} }
}

pub mod remote_schema;
