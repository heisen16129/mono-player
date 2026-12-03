use serde::{Deserialize, Serialize};
use std::{
    sync::Mutex,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SleepTimerAction {
    Stop,
    Exit,
    FinishTrack,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SleepTimerSnapshot {
    pub(crate) action: SleepTimerAction,
    pub(crate) ends_at_ms: Option<u64>,
    pub(crate) is_active: bool,
    pub(crate) is_paused: bool,
    pub(crate) remaining_seconds: u64,
    pub(crate) total_seconds: u64,
}

#[derive(Debug)]
struct SleepTimerInner {
    action: SleepTimerAction,
    ends_at_ms: Option<u64>,
    generation: u64,
    paused_remaining_seconds: Option<u64>,
    pending_finish_track: bool,
    total_seconds: u64,
}

impl Default for SleepTimerInner {
    fn default() -> Self {
        Self {
            action: SleepTimerAction::Stop,
            ends_at_ms: None,
            generation: 0,
            paused_remaining_seconds: None,
            pending_finish_track: false,
            total_seconds: 0,
        }
    }
}

#[derive(Default)]
pub(crate) struct SleepTimerState {
    inner: Mutex<SleepTimerInner>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

fn remaining_seconds_for(ends_at_ms: Option<u64>) -> u64 {
    let Some(ends_at_ms) = ends_at_ms else {
        return 0;
    };
    let now = now_ms();
    if ends_at_ms <= now {
        0
    } else {
        ((ends_at_ms - now) as f64 / 1000.0).ceil() as u64
    }
}

fn snapshot_from_inner(inner: &SleepTimerInner) -> SleepTimerSnapshot {
    let active_remaining_seconds = remaining_seconds_for(inner.ends_at_ms);
    SleepTimerSnapshot {
        action: inner.action,
        ends_at_ms: inner.ends_at_ms,
        is_active: inner.ends_at_ms.is_some(),
        is_paused: inner.paused_remaining_seconds.is_some(),
        remaining_seconds: inner
            .paused_remaining_seconds
            .unwrap_or(active_remaining_seconds),
        total_seconds: inner.total_seconds,
    }
}

fn emit_status(app: &AppHandle, snapshot: &SleepTimerSnapshot) {
    if let Ok(value)=serde_json::to_value(snapshot){crate::plugin_host::sleep_timer_remote::emit(app,&value);}
}

impl SleepTimerState {
    fn snapshot(&self) -> Result<SleepTimerSnapshot, String> {
        let inner = self.inner.lock().map_err(|err| err.to_string())?;
        Ok(snapshot_from_inner(&inner))
    }

    fn clear(&self) -> Result<SleepTimerSnapshot, String> {
        let mut inner = self.inner.lock().map_err(|err| err.to_string())?;
        inner.ends_at_ms = None;
        inner.generation = inner.generation.wrapping_add(1);
        inner.paused_remaining_seconds = None;
        inner.pending_finish_track = false;
        Ok(snapshot_from_inner(&inner))
    }

    fn pause(&self) -> Result<SleepTimerSnapshot, String> {
        let mut inner = self.inner.lock().map_err(|err| err.to_string())?;
        if inner.ends_at_ms.is_none() {
            return Ok(snapshot_from_inner(&inner));
        }
        inner.paused_remaining_seconds = Some(remaining_seconds_for(inner.ends_at_ms).max(1));
        inner.ends_at_ms = None;
        inner.generation = inner.generation.wrapping_add(1);
        Ok(snapshot_from_inner(&inner))
    }

    fn resume(&self, app: AppHandle) -> Result<SleepTimerSnapshot, String> {
        let (generation, snapshot) = {
            let mut inner = self.inner.lock().map_err(|err| err.to_string())?;
            let Some(remaining_seconds) = inner.paused_remaining_seconds.take() else {
                return Ok(snapshot_from_inner(&inner));
            };
            inner.ends_at_ms =
                Some(now_ms().saturating_add(remaining_seconds.saturating_mul(1000)));
            inner.generation = inner.generation.wrapping_add(1);
            (inner.generation, snapshot_from_inner(&inner))
        };
        spawn_timer_runner(app, generation);
        Ok(snapshot)
    }

    fn start(
        &self,
        app: AppHandle,
        minutes: u64,
        action: SleepTimerAction,
    ) -> Result<SleepTimerSnapshot, String> {
        let minutes = minutes.clamp(1, 999);
        let total_seconds = minutes * 60;
        let (generation, snapshot) = {
            let mut inner = self.inner.lock().map_err(|err| err.to_string())?;
            inner.action = action;
            inner.ends_at_ms = Some(now_ms().saturating_add(total_seconds.saturating_mul(1000)));
            inner.generation = inner.generation.wrapping_add(1);
            inner.paused_remaining_seconds = None;
            inner.pending_finish_track = false;
            inner.total_seconds = total_seconds;
            (inner.generation, snapshot_from_inner(&inner))
        };
        spawn_timer_runner(app, generation);
        Ok(snapshot)
    }

    fn timer_generation_matches(&self, generation: u64) -> Result<bool, String> {
        let inner = self.inner.lock().map_err(|err| err.to_string())?;
        Ok(inner.generation == generation && inner.ends_at_ms.is_some())
    }

    fn complete_timer(&self, generation: u64) -> Result<Option<SleepTimerAction>, String> {
        let mut inner = self.inner.lock().map_err(|err| err.to_string())?;
        if inner.generation != generation || inner.ends_at_ms.is_none() {
            return Ok(None);
        }
        let action = inner.action;
        inner.ends_at_ms = None;
        inner.paused_remaining_seconds = None;
        inner.generation = inner.generation.wrapping_add(1);
        inner.pending_finish_track = matches!(action, SleepTimerAction::FinishTrack);
        Ok(Some(action))
    }

    fn consume_finish_track_pending(&self) -> Result<bool, String> {
        let mut inner = self.inner.lock().map_err(|err| err.to_string())?;
        if !inner.pending_finish_track {
            return Ok(false);
        }
        inner.pending_finish_track = false;
        Ok(true)
    }
}

fn spawn_timer_runner(app: AppHandle, generation: u64) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_millis(1000));

        let state = app.state::<SleepTimerState>();
        match state.timer_generation_matches(generation) {
            Ok(true) => {}
            _ => break,
        }

        let snapshot = match state.snapshot() {
            Ok(snapshot) => snapshot,
            Err(_) => break,
        };
        emit_status(&app, &snapshot);

        if snapshot.remaining_seconds > 0 {
            continue;
        }

        let action = match state.complete_timer(generation) {
            Ok(Some(action)) => action,
            _ => break,
        };
        if let Ok(snapshot) = state.snapshot() {
            emit_status(&app, &snapshot);
        }

        match action {
            SleepTimerAction::Stop => {
                let _ = crate::plugin_host::playback_remote::player::stop_playback(&app);
            }
            SleepTimerAction::Exit => {
                let _ = crate::plugin_host::playback_remote::player::stop_playback(&app);
                app.exit(0);
            }
            SleepTimerAction::FinishTrack => {}
        }
        break;
    });
}

pub(crate) fn consume_finish_track_pending(app: &AppHandle) -> bool {
    app.state::<SleepTimerState>()
        .consume_finish_track_pending()
        .unwrap_or(false)
}



#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Start {minutes:u64,action:SleepTimerAction}

pub(crate) fn dispatch_remote(app:&AppHandle,request:&crate::models::plugin_host::Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->crate::models::plugin_host::Result<serde_json::Value>{
    use crate::{models::plugin_host::{ErrorCode,HostError},plugin_host::{commands::HostState,requests::authorized_all}};
    let host=app.state::<HostState>();let state=app.state::<SleepTimerState>();
    let permission=if request.method=="get"{"sleep-timer.read"}else{"sleep-timer.control"};
    let snapshot=authorized_all(&host.lifecycle,&context.access.consumer_binding,&["services.call",permission],||{
        context.check()?;
        if request.method!="start" && !request.params.as_object().is_some_and(|object|object.is_empty()){return Err(HostError::invalid("Sleep timer method accepts no parameters"));}
        let result=match request.method.as_str(){
            "get"=>state.snapshot(),
            "clear"=>state.clear(),
            "pause"=>state.pause(),
            "resume"=>state.resume(app.clone()),
            "start"=>{
                let input:Start=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid sleep timer parameters"))?;
                if !(1..=999).contains(&input.minutes){return Err(HostError::invalid("Sleep timer duration must be 1 to 999 minutes"));}
                state.start(app.clone(),input.minutes,input.action)
            },
            _=>return Err(HostError::invalid("Unknown sleep timer method")),
        };
        result.map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Sleep timer is unavailable"))
    })?;
    if request.method!="get"{emit_status(app,&snapshot);}
    context.check()?;
    serde_json::to_value(snapshot).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode sleep timer status"))
}



pub(crate) fn finish_track_pending(app:&AppHandle)->bool{
    app.state::<SleepTimerState>().inner.lock().map(|inner|inner.pending_finish_track).unwrap_or(true)
}
