// Counts the managed group, ignoring zombies. Observed escaping descendants
// make the scope permanently unknown; never signal a recycled descendant PID.
use super::{failure,Fault,Result};
use std::collections::BTreeMap;
struct Member{pid:i32,parent:i32,group:i32,generation:u128,zombie:bool}
pub(super) struct Tree{group:i32,known:BTreeMap<i32,u128>,escaped:bool}
impl Tree {
    pub(super) fn new(group:i32)->Self{Self{group,known:BTreeMap::new(),escaped:false}}
    pub(super) fn active(&mut self)->Result<u32>{
        let rows=snapshot(self.group,&self.known)?;
        let leader=rows.iter().find(|row|row.pid==self.group).ok_or(Fault{reason:"unknown-state",message:"Process group leader identity is unavailable"})?;
        if self.known.get(&leader.pid).is_some_and(|generation|*generation!=leader.generation){return Err(failure("Process leader identity changed"));}
        self.known.insert(leader.pid,leader.generation);
        let identities:BTreeMap<_,_>=rows.iter().map(|row|(row.pid,row.generation)).collect();
        loop {
            let mut changed=false;
            for row in &rows {
                let parent_owned=self.known.get(&row.parent).is_some_and(|generation|identities.get(&row.parent)==Some(generation));
                if row.group==self.group || parent_owned {changed|=self.known.insert(row.pid,row.generation)!=Some(row.generation);}
            }
            if self.known.len()>65536{return Err(Fault{reason:"unknown-state",message:"Process tree metadata budget exceeded"});}
            if !changed{break;}
        }
        self.escaped|=rows.iter().any(|row|!row.zombie && row.group!=self.group && self.known.get(&row.pid)==Some(&row.generation));
        if self.escaped{return Err(Fault{reason:"unknown-state",message:"A descendant escaped the managed process group"});}
        Ok(rows.iter().filter(|row|row.group==self.group && !row.zombie).count() as u32)
    }
}
#[cfg(target_os="linux")]
fn snapshot(_group:i32,_known:&BTreeMap<i32,u128>)->Result<Vec<Member>> {
    use crate::plugin_host::storage_files::TaskFiles;
    let files=TaskFiles::read_scope("/proc".into()).map_err(|_|failure("Cannot inspect process metadata"))?;
    let entries=files.entries(std::path::Path::new("/proc")).map_err(|_|failure("Cannot list process metadata"))?;
    let mut rows=Vec::new();
    for entry in entries {
        let entry=entry.map_err(|_|failure("Cannot inspect process metadata entry"))?;
        let Some(pid)=entry.file_name().to_str().and_then(|name|name.parse::<i32>().ok()) else{continue;};
        let text=match files.read_text(&entry.path().join("stat"),65536){Ok(text)=>text,Err(error) if error.kind()==std::io::ErrorKind::NotFound=>continue,Err(_)=>return Err(Fault{reason:"unknown-state",message:"Process metadata is not fully observable"})};
        let Some(row)=parse_stat(pid,&text) else{return Err(failure("Invalid process metadata"));};rows.push(row);
        if rows.len()>65536{return Err(failure("Process metadata budget exceeded"));}
    }
    Ok(rows)
}
#[cfg(target_os="linux")]
fn parse_stat(pid:i32,text:&str)->Option<Member>{
    let fields=text.rsplit_once(") ")?.1.split_whitespace().collect::<Vec<_>>();
    Some(Member{pid,parent:fields.get(1)?.parse().ok()?,group:fields.get(2)?.parse().ok()?,generation:fields.get(19)?.parse().ok()?,zombie:*fields.first()?=="Z"})
}
#[cfg(target_os="macos")]
fn snapshot(group:i32,known:&BTreeMap<i32,u128>)->Result<Vec<Member>> {
    use std::collections::BTreeSet;
    let mut pending:BTreeSet<_>=known.keys().copied().chain(Some(group)).collect();
    pending.extend(list_pids(|buffer,size|unsafe{libc::proc_listpgrppids(group,buffer,size)})?);
    let mut visited=BTreeSet::new();let mut rows=Vec::new();
    while let Some(pid)=pending.pop_first(){
        if pid<=0 || !visited.insert(pid){continue;}
        if visited.len()>65536{return Err(failure("Process metadata budget exceeded"));}
        let mut info:libc::proc_bsdinfo=unsafe{std::mem::zeroed()};let size=std::mem::size_of_val(&info) as i32;
        if unsafe{libc::proc_pidinfo(pid,libc::PROC_PIDTBSDINFO,0,(&mut info as *mut libc::proc_bsdinfo).cast(),size)}!=size {
            if super::io::errno()==libc::ESRCH{continue;}return Err(Fault{reason:"unknown-state",message:"Process metadata is not fully observable"});
        }
        let generation=(info.pbi_start_tvsec as u128)*1_000_000+info.pbi_start_tvusec as u128;
        // A previously observed descendant PID can have been recycled. Do not
        // adopt the unrelated replacement or enumerate its children.
        if info.pbi_pgid as i32!=group && known.get(&pid).is_some_and(|old|*old!=generation){continue;}
        pending.extend(list_pids(|buffer,size|unsafe{libc::proc_listchildpids(pid,buffer,size)})?);
        rows.push(Member{pid,parent:info.pbi_ppid as i32,group:info.pbi_pgid as i32,generation,zombie:info.pbi_status==libc::SZOMB});
    }
    Ok(rows)
}
#[cfg(target_os="macos")]
fn list_pids(list:impl Fn(*mut libc::c_void,i32)->i32)->Result<Vec<i32>> {
    unsafe{*libc::__error()=0;}
    let count=list(std::ptr::null_mut(),0);
    if count<0 || (count==0 && super::io::errno()!=0 && super::io::errno()!=libc::ESRCH) || count>65536{return Err(failure("Cannot size process metadata"));}
    let mut pids=vec![0i32;(count as usize+32).min(65536)];
    unsafe{*libc::__error()=0;}
    let count=list(pids.as_mut_ptr().cast(),std::mem::size_of_val(pids.as_slice()) as i32);
    if count<0 || (count==0 && super::io::errno()!=0 && super::io::errno()!=libc::ESRCH) || count as usize>=pids.len(){return Err(failure("Process metadata snapshot is incomplete"));}
    pids.truncate(count as usize);Ok(pids)
}
