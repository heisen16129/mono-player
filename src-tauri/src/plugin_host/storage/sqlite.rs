//! Private mono.storage-sqlite backend: connection, transaction and parameterized SQL execution.
mod access;
mod control;
mod session;
mod schema;
mod pool;
pub(crate) use control::Control;
pub(crate) use session::Session;
use super::domain::catalog;
use crate::models::{plugin_host::{ErrorCode,HostError,Result},sqlite_domain::{DomainOperation,OperationMode,Owner}};
use rusqlite::{Connection,TransactionBehavior};
use std::{path::Path,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::Duration};

pub(crate) trait Adapter:DomainOperation {
    fn execute(session:&Session<'_>,input:Self::Input)->Result<Self::Output>;
}
#[derive(Clone)]
pub(in crate::plugin_host::storage) struct Backend {inner:Arc<Inner>}
struct Inner {pool:pool::Pool,closed:Arc<AtomicBool>}


impl Backend {
    /// Host boot only: current schema initialization, never an upgrade or data import.
    pub(crate) fn open(root:&Path)->Result<Self> {
        let db=Connection::open(crate::paths::database(root).join("mono.sqlite")).map_err(sql_error)?;
        db.busy_timeout(Duration::from_millis(25)).map_err(sql_error)?;
        db.execute_batch("PRAGMA foreign_keys=ON;").map_err(sql_error)?;
        let mode:String=db.query_row("PRAGMA journal_mode=WAL",[],|row|row.get(0)).map_err(sql_error)?;
        if mode!="wal"{return Err(unavailable());}
        Self::initialize(db)
    }
    fn initialize(mut db:Connection)->Result<Self>{
        crate::database::init_database(&db).map_err(sql_error)?;
        crate::plugin_host::repository::initialize(&mut db)?;
        crate::plugin_host::repository::operations::initialize(&db)?;
        schema::validate(&db)?;
        crate::plugin_host::library_remote::repository::collection_count::register_functions(&db).map_err(sql_error)?;
        let path=db.path().filter(|path|!path.is_empty()).map(std::path::PathBuf::from);
        let pool=pool::Pool::new(Arc::new(Mutex::new(Some(db))),path.as_deref())?;
        Ok(Self{inner:Arc::new(Inner{pool,closed:Arc::new(AtomicBool::new(false))})})
    }
    
    
    
    pub(crate) fn run<A:Adapter>(&self,owner:Owner,input:A::Input,control:&Control)->Result<A::Output> {
        self.execute::<A>(owner,input,control,true)
    }
    /// Callbacks holding lifecycle/history locks must never queue behind another operation.
    pub(crate) fn run_immediate<A:Adapter>(&self,owner:Owner,input:A::Input,control:&Control)->Result<A::Output>{
        self.execute::<A>(owner,input,control,false)
    }
    fn execute<A:Adapter>(&self,owner:Owner,input:A::Input,control:&Control,wait:bool)->Result<A::Output>{
        let declaration=A::DECLARATION;
        catalog::validate(declaration).map_err(|_|HostError::invalid("Invalid native SQLite declaration"))?;
        // Owner is supplied by native service wiring, never a Remote field.
        if declaration.domains.iter().any(|domain|domain.owner()!=owner){return Err(HostError::new(ErrorCode::PermissionDenied,"SQLite domain owner mismatch"));}
        control.check(&self.inner.closed)?;
        A::validate(&input)?;
        let lease=self.inner.pool.acquire(declaration.mode,control,&self.inner.closed,wait)?;
        let db=lease.connection()?;
        control.check(&self.inner.closed)?;
        transact::<A>(db,input,control,&self.inner.closed)
    }
    
    /// Reject new work immediately; the deadline bounds waiting for the active transaction.
    pub(crate) fn close(&self,control:&Control)->Result<()> {
        self.inner.closed.store(true,Ordering::SeqCst);
        self.inner.pool.close(control)
    }
}
fn transact<A:Adapter>(db:&Connection,input:A::Input,control:&Control,closed:&Arc<AtomicBool>)->Result<A::Output>{
    let declaration=A::DECLARATION;
    let tx=rusqlite::Transaction::new_unchecked(db,match declaration.mode{OperationMode::ReadOnly=>TransactionBehavior::Deferred,OperationMode::WriteTransaction=>TransactionBehavior::Immediate})
        .map_err(|error|control.check(closed).err().unwrap_or_else(||sql_error(error)))?;
    tx.authorizer(Some(move|context:rusqlite::hooks::AuthContext<'_>|access::authorize(context,declaration)));
    let progress=control.clone();let progress_closed=Arc::clone(closed);
    tx.progress_handler(1000,Some(move||progress.check(&progress_closed).is_err()));
    // Always remove hooks before rollback/commit, including unwinding adapters.
    let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||A::execute(&Session{db:&tx},input)));
    tx.authorizer(None::<fn(rusqlite::hooks::AuthContext<'_>)->rusqlite::hooks::Authorization>);
    tx.progress_handler(0,None::<fn()->bool>);
    let output=match result {Ok(result)=>{control.check(closed)?;result?},Err(_)=>return Err(HostError::new(ErrorCode::Internal,"SQLite adapter panicked"))};
    tx.commit().map_err(sql_error)?;
    Ok(output)
}
/// Fixture adapter runner: executes the same transaction, authorizer and adapter as production.

fn unavailable()->HostError {HostError::new(ErrorCode::ServiceUnavailable,"SQLite provider is unavailable")}
fn sql_error(error:rusqlite::Error)->HostError {
    let code=match error.sqlite_error_code(){
        Some(rusqlite::ErrorCode::AuthorizationForStatementDenied)=>ErrorCode::PermissionDenied,
        Some(rusqlite::ErrorCode::DatabaseBusy|rusqlite::ErrorCode::DatabaseLocked|rusqlite::ErrorCode::ConstraintViolation)=>ErrorCode::Conflict,
        _=>ErrorCode::Internal,
    };
    HostError::new(code,format!("SQLite operation failed: {error}"))
}


