//! Connections stay private to the SQLite backend. Each lease owns one whole operation.
use super::{Control,sql_error,unavailable};
use crate::models::{plugin_host::Result,sqlite_domain::OperationMode};
use rusqlite::{Connection,OpenFlags};
use std::{collections::VecDeque,path::Path,sync::{Arc,Mutex,MutexGuard,TryLockError,atomic::AtomicBool},time::Duration};

const READERS:usize=3;
pub(super) struct Pool {
    writer:Arc<Mutex<Option<Connection>>>,
    readers:Option<Mutex<Readers>>,
    writes:Mutex<VecDeque<Arc<()>>>,
}
struct Readers {idle:Vec<Connection>,total:usize}
pub(super) struct Lease<'a>(Borrowed<'a>);
enum Borrowed<'a> {
    Writer {connection:MutexGuard<'a,Option<Connection>>,_turn:Turn<'a>},
    Reader {connection:Option<Connection>,pool:&'a Mutex<Readers>},
}
struct Turn<'a>{queue:&'a Mutex<VecDeque<Arc<()>>>,id:Arc<()>}
impl Drop for Turn<'_>{fn drop(&mut self){if let Ok(mut queue)=self.queue.lock(){queue.retain(|id|!Arc::ptr_eq(id,&self.id));}}}
impl Drop for Lease<'_>{fn drop(&mut self){if let Borrowed::Reader{connection,pool}=&mut self.0{if let Some(connection)=connection.take(){if let Ok(mut readers)=pool.lock(){readers.idle.push(connection);}}}}}
impl Lease<'_>{pub(super) fn connection(&self)->Result<&Connection>{match &self.0{Borrowed::Writer{connection,..}=>connection.as_ref().ok_or_else(unavailable),Borrowed::Reader{connection,..}=>connection.as_ref().ok_or_else(unavailable)}}}
impl Pool {
    pub(super) fn new(writer:Arc<Mutex<Option<Connection>>>,path:Option<&Path>)->Result<Self>{
        let readers=if let Some(path)=path {
            let mut idle=Vec::with_capacity(READERS);
            for _ in 0..READERS {
                let db=Connection::open_with_flags(path,OpenFlags::SQLITE_OPEN_READ_ONLY|OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(sql_error)?;
                db.busy_timeout(Duration::from_millis(25)).map_err(sql_error)?;
                db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA query_only=ON;").map_err(sql_error)?;
                crate::plugin_host::library_remote::repository::collection_count::register_functions(&db).map_err(sql_error)?;
                idle.push(db);
            }
            Some(Mutex::new(Readers{total:idle.len(),idle}))
        }else{None}; // Only in-memory test fixtures use the single shared connection.
        Ok(Self{writer,readers,writes:Mutex::new(VecDeque::new())})
    }
    pub(super) fn acquire(&self,mode:OperationMode,control:&Control,closed:&AtomicBool,wait:bool)->Result<Lease<'_>>{
        if matches!(mode,OperationMode::ReadOnly){if let Some(pool)=&self.readers {
            loop {
                control.check(closed)?;
                match pool.try_lock(){
                    Ok(mut readers)=>if let Some(connection)=readers.idle.pop(){return Ok(Lease(Borrowed::Reader{connection:Some(connection),pool}));},
                    Err(TryLockError::WouldBlock)=>{},Err(_)=>return Err(unavailable()),
                }
                if !wait{return Err(busy());}std::thread::sleep(Duration::from_millis(2));
            }
        }}
        control.check(closed)?;
        let id=Arc::new(());
        self.writes.lock().map_err(|_|unavailable())?.push_back(Arc::clone(&id));
        let turn=Turn{queue:&self.writes,id};
        loop {
            control.check(closed)?;
            let first=self.writes.lock().map_err(|_|unavailable())?.front().is_some_and(|id|Arc::ptr_eq(id,&turn.id));
            if first{match self.writer.try_lock(){
                Ok(connection)=>{if connection.is_none(){return Err(unavailable());}return Ok(Lease(Borrowed::Writer{connection,_turn:turn}));},
                Err(TryLockError::WouldBlock)=>{},Err(_)=>return Err(unavailable()),
            }}
            if !wait{return Err(busy());}std::thread::sleep(Duration::from_millis(2));
        }
    }
    pub(super) fn close(&self,control:&Control)->Result<()>{
        loop {
            control.verify()?;
            let writer_closed=match self.writer.try_lock(){Ok(mut writer)=>{writer.take();true},Err(TryLockError::WouldBlock)=>false,Err(_)=>return Err(unavailable())};
            let readers_closed=if let Some(pool)=&self.readers {
                let mut readers=pool.lock().map_err(|_|unavailable())?;
                let idle=std::mem::take(&mut readers.idle);readers.total-=idle.len();drop(idle);readers.total==0
            }else{true};
            if writer_closed && readers_closed{return Ok(());}std::thread::sleep(Duration::from_millis(2));
        }
    }
    
    
}
fn busy()->crate::models::plugin_host::HostError{crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::Conflict,"SQLite provider is busy")}
