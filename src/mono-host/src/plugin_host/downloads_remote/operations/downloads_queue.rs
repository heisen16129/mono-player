use super::downloads_enqueue::{download_lease, send};
use crate::{
    models::plugin_host::{ErrorCode, HostError, Result},
    plugin_host::{commands::HostState, requests::{authorized_all, Deadline},
        remote::native::CallContext, storage::{domain::Domains, sqlite::Control},
        downloads_remote::{state::DownloadState, repository::downloads_domain,
            downloads::{DownloadQueueEvent, DownloadTrackRequest, ResolvedDownloadTrackRequest},
            models::download_record::DownloadAdmission}},
};

use std::time::Duration;

type Resolved = (ResolvedDownloadTrackRequest, Option<crate::plugin_host::remote::media_cache::Asset>);

pub(super) fn schedule(
    app: &crate::context::HostContext, context: &CallContext<'_>, permissions: &'static [&'static str],
    admission: DownloadAdmission,
    resolve: impl FnOnce(&crate::context::HostContext, &CallContext<'_>, &mut DownloadTrackRequest) -> Result<Resolved> + Send + 'static,
) -> Result<()> {
    let mut item = match &admission { DownloadAdmission::New {target,..} => target.item.clone(), DownloadAdmission::Retry {target,..} => target.item.clone() };
    let run=admission.run().to_owned();
    let backend=download_lease(app)?;
    let state=app.state::<DownloadState>();
    let _mutation=state.download_mutation.lock().map_err(|_|super::downloads::busy())?;
    authorized_all(&app.state::<HostState>().lifecycle,&context.access.consumer_binding,permissions,||context.check())?;
    downloads_domain::admit(&app.state::<Domains>(),admission,&Control::from_remote(context))?;
    let _ = crate::plugin_host::service_events::emit_download(app,&DownloadQueueEvent { task_id:item.id.clone(),..event(&run,"queued",None) });
    let task_app=app.clone();let access=context.access.clone();
    let failed_run=run.clone();
    let submit=state.submit(move || {
        let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| -> Result<()> {
            let host=task_app.state::<HostState>();
            // A queued task has its own lifetime; the completed enqueue RPC's deadline does not apply.
            let ticket=host.remote_calls.start(&access.consumer_binding,&access.consumer_module,&run,"download-task")?;
            let context=CallContext { access:&access, deadline:Deadline::after(Duration::from_secs(120)), ticket:&ticket };
            let check=|| {
                context.check()?;
                if !backend.upgrade().is_some_and(|lease|lease.load(std::sync::atomic::Ordering::Acquire)) { return Err(HostError::new(ErrorCode::PluginDisabled,"Download service has stopped")); }
                let current=downloads_domain::identity(&task_app.state::<Domains>(),&item.id,&Control::from_remote(&context))?;
                if !current.is_some_and(|current|current.run.as_deref()==Some(&run)) { return Err(HostError::new(ErrorCode::Cancelled,"Download task was removed")); }
                Ok(())
            };
            check()?;
            let resolving=event(&run,"resolving",None);
            let saved=downloads_domain::apply_event(&task_app.state::<Domains>(),resolving.clone(),&Control::from_remote(&context))?
                .ok_or_else(||HostError::new(ErrorCode::Cancelled,"Download task was removed"))?;
            let _ = crate::plugin_host::service_events::emit_download(&task_app,&DownloadQueueEvent { task_id:saved.id,..resolving });
            let request=item.download_request.as_mut().ok_or_else(||HostError::invalid("Missing download request"))?;
            let (resolved,media)=resolve(&task_app,&context,request)?;
            check()?;
            item.title=resolved.title.clone();item.artist=resolved.artist.clone();item.album=resolved.album.clone();item.duration=resolved.duration;item.artwork=resolved.artwork.clone();
            send(&task_app,&context,permissions,item.clone(),run.clone(),resolved,media)?;
            // Only begin resolving the next task when this task has finished or was removed.
            loop {
                let current=downloads_domain::identity(&task_app.state::<Domains>(),&item.id,&Control::new(Deadline::after(Duration::from_secs(5))))?;
                if !current.is_some_and(|current|current.run.as_deref()==Some(&run)) { break; }
                std::thread::sleep(Duration::from_millis(200));
            }
            Ok(())
        })).unwrap_or_else(|_|Err(HostError::new(ErrorCode::Internal,"Download task panicked")));
        if let Err(error)=result { crate::plugin_host::downloads_remote::download_records::handle_event(&task_app,event(&run,"failed",Some(error.message))); }
    });
    if let Err(message)=submit {
        crate::plugin_host::downloads_remote::download_records::handle_event(app,event(&failed_run,"failed",Some(message.clone())));
        return Err(HostError::new(ErrorCode::ServiceUnavailable,message));
    }
    Ok(())
}
fn event(run:&str,status:&str,error:Option<String>)->DownloadQueueEvent {
    DownloadQueueEvent { task_id:run.into(),status:status.into(),progress:0,file_path:None,lyrics_path:None,error }
}
