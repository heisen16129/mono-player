use super::*;
use crate::plugin_host::{commands::HostState,gateway::Binding,storage_files::{Reader,open_resolved_reader}};

/// Called only after the playback service has resolved and authorized its source.
pub(crate) fn open(app:&AppHandle,path:&str)->Result<Reader,String>{
    let host=app.state::<HostState>();
    let life=host.lifecycle.lock().map_err(|_|"File authorization unavailable")?;
    let instances = life.snapshot();
    let instance = instances.into_iter().find(|item| {
        item.plugin_id == "mono.playback" || (item.host_owned && item.plugin_id == "mono.cli")
    }).ok_or("Playback plugin unavailable")?;
    let owner=Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision};
    let registry=host.remote_services.lock().map_err(|_|"File registry unavailable")?;
    let path=Path::new(path);
    if !path.is_absolute(){return Err("Playback requires an absolute resolved source".into());}
    open_resolved_reader(path,&owner,&life,&registry).map_err(|error|error.message)
}
