use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub(super) const MAX_SPEC_BYTES: usize = 65_536;
pub(super) const MAX_STREAM_BYTES: usize = 4 * 1024 * 1024;
pub(super) const MAX_CHUNK_BYTES: usize = 65_536;
pub(super) const MAX_OFFSET: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum EnvironmentMode { Inherit, Empty }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
pub(super) enum OutputPolicy {
    Ignore {},
    Inherit {},
    Collect { #[serde(rename = "maxRetainedBytes")] max_retained_bytes: usize },
}
impl OutputPolicy {
    pub(super) fn retained_bytes(&self) -> usize {
        match self { Self::Collect { max_retained_bytes } => *max_retained_bytes, _ => 0 }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct SpawnSpec {
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: String,
    pub env_mode: EnvironmentMode,
    pub env: BTreeMap<String, Option<String>>,
    pub stdin: InputMode,
    pub stdout: OutputPolicy,
    pub stderr: OutputPolicy,
    pub grace_ms: u64,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum InputMode { Ignore, Pipe }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct SpawnRequest {
    pub request_id: String,
    pub startup_timeout_ms: u64,
    pub spec: SpawnSpec,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub restart: Option<super::restart::Policy>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Fault {
    pub reason: &'static str,
    pub message: &'static str,
}
pub(super) type Result<T> = std::result::Result<T, Fault>;
pub(super) fn invalid(message: &'static str) -> Fault { Fault { reason: "invalid-spec", message } }

impl SpawnRequest {
    pub(super) fn validate(&self, windows: bool) -> Result<()> {
        if let Some(restart)=&self.restart{restart.validate()?;}
        if self.request_id.is_empty() || self.request_id.len() > 128 || !self.request_id.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)) {
            return Err(invalid("Invalid business request ID"));
        }
        if !(100..=10_000).contains(&self.startup_timeout_ms) || !(100..=10_000).contains(&self.spec.grace_ms) {
            return Err(invalid("Invalid startup or termination timeout"));
        }
        let spec = &self.spec;
        if spec.args.len() > 256 || spec.env.len() > 256 || spec.executable.is_empty() {
            return Err(invalid("Invalid executable or argument count"));
        }
        let encoded = serde_json::to_vec(spec).map_err(|_| invalid("Cannot encode process specification"))?;
        if encoded.len() > MAX_SPEC_BYTES { return Err(invalid("Process specification exceeds 64 KiB")); }
        if spec.executable.contains('\0') || spec.cwd.contains('\0') || spec.args.iter().any(|value|value.contains('\0')) {
            return Err(invalid("Process arguments contain NUL"));
        }
        super::environment::normalize(&spec.env, windows)?;
        if !absolute(&spec.cwd, windows) { return Err(invalid("Working directory must be absolute")); }
        if !absolute(&spec.executable, windows) && spec.executable.contains(if windows { &['/', '\\'][..] } else { &['/'][..] }) {
            return Err(invalid("Executable must be absolute or a bare program name"));
        }
        if windows {
            let executable = spec.executable.to_ascii_lowercase();
            if executable.ends_with(".cmd") || executable.ends_with(".bat") {
                return Err(invalid("Scripts require an explicit command interpreter"));
            }
        }
        for policy in [&spec.stdout, &spec.stderr] {
            if let OutputPolicy::Collect { max_retained_bytes } = policy {
                if !(1..=MAX_STREAM_BYTES).contains(max_retained_bytes) { return Err(invalid("Invalid retained output size")); }
            }
        }
        Ok(())
    }

    /// Request equality is lexical, never a new PATH or filesystem resolution.
    pub(super) fn fingerprint(&self, windows: bool) -> Result<Vec<u8>> {
        self.validate(windows)?;
        let mut normalized = self.clone();
        normalized.request_id.clear();
        normalized.spec.cwd = lexical(&normalized.spec.cwd, windows)?;
        if absolute(&normalized.spec.executable, windows) {
            normalized.spec.executable = lexical(&normalized.spec.executable, windows)?;
        }
        normalized.spec.env = super::environment::normalize(&normalized.spec.env, windows)?;
        serde_json::to_vec(&normalized).map_err(|_| invalid("Cannot encode request fingerprint"))
    }
}

pub(super) fn absolute(path: &str, windows: bool) -> bool {
    if windows {
        let path = path.replace('/', "\\");
        let bytes = path.as_bytes();
        (bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\')
            || (path.starts_with("\\\\") && path[2..].split('\\').filter(|v|!v.is_empty()).count() >= 2)
    } else { path.starts_with('/') }
}

fn lexical(path: &str, windows: bool) -> Result<String> {
    if !absolute(path, windows) { return Err(invalid("Path must be absolute")); }
    let normalized = if windows { path.replace('/', "\\") } else { path.to_owned() };
    let separator = if windows { '\\' } else { '/' };
    let (prefix, remainder, protected) = if windows && normalized.starts_with("\\\\?\\UNC\\") {
        ("\\\\".to_owned(), &normalized[2..], 4)
    } else if windows && normalized.starts_with("\\\\") {
        ("\\\\".to_owned(), &normalized[2..], 2)
    } else if windows { (normalized[..3].to_owned(), &normalized[3..], 0) }
    else { ("/".to_owned(), &normalized[1..], 0) };
    let mut parts = Vec::new();
    for part in remainder.split(separator).filter(|v| !v.is_empty() && *v != ".") {
        if part == ".." {
            if parts.len() > protected { parts.pop(); }
        } else { parts.push(part); }
    }
    Ok(prefix + &parts.join(&separator.to_string()))
}

pub(super) fn effective_grace(grace_ms: u64, remaining_ms: u64) -> u64 {
    grace_ms.min(remaining_ms.saturating_sub(100))
}
