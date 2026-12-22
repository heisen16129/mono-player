use super::*;
use crate::models::plugin_host::time::MediaSeconds;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct StagedSource {
    token: String,
    source: String,
    position: MediaSeconds,
    cache_identity: Option<OnlineAudioCacheIdentity>,
    #[serde(default)]
    fade: bool,
    fade_duration_ms: Option<u64>,
    file: Option<crate::plugin_host::storage_files::ReadDescriptor>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Activation {
    token: String,
}

#[derive(Default)]
pub(super) struct Staging(Option<StagedSource>);
impl Staging {
    pub(super) fn prepare(&mut self, value: Value) -> Result<(), String> {
        self.0 = None;
        let source: StagedSource =
            serde_json::from_value(value).map_err(|_| "Invalid staged source")?;
        if uuid::Uuid::parse_str(&source.token).is_err() || source.source.trim().is_empty() {
            return Err("Invalid staged source".into());
        }
        self.0 = Some(source);
        Ok(())
    }
    fn take(&mut self, value: Value) -> Result<StagedSource, String> {
        let pending = self.0.take().ok_or("No staged source")?;
        let activation: Activation =
            serde_json::from_value(value).map_err(|_| "Invalid activation")?;
        if activation.token != pending.token {
            return Err("Staged source was replaced".into());
        }
        Ok(pending)
    }
    pub(super) fn activate(
        &mut self,
        backend: &mut AudioBackend,
        cache_dir: &str,
        value: Value,
    ) -> Result<(), String> {
        let source = self.take(value)?;
        if source.source.starts_with("http://") || source.source.starts_with("https://") {
            backend.play_url(
                source.source,
                true,
                source.fade,
                source.fade_duration_ms,
                source.cache_identity,
                PathBuf::from(cache_dir),
            )?;
        } else {
            let descriptor=source.file.ok_or("Local playback requires a file session")?;
            let decoder=super::session_media::decode(descriptor)?;
            backend.start_local_decoder(decoder,source.source,source.fade,source.fade_duration_ms,false)?;
        }
        let position = f64::from(source.position);
        if position > 0.0 {
            backend.seek(position)?;
        }
        Ok(())
    }
}


