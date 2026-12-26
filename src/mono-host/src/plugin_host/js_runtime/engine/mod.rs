//! In-process JavaScript engine for host code.

use rquickjs::promise::MaybePromise;
use rquickjs::{
    AsyncContext, CatchResultExt, Function, Module, Object, Persistent,
};
use serde_json::Value;

mod crypto;
mod host;
mod http;
pub use http::install_http;
mod text;
pub use text::install_text_helpers;
mod worker;
pub use worker::ScriptWorker;
pub use host::HostRequest;

/// HTTP dispatch is selected by the module's actual function exports, not a
/// second runtime permission or a plugin-specific manifest flag.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HttpMode { Generic, Media }

/// A loaded ES module with a reusable JavaScript execution context.
pub struct ScriptModule {
    // Drop the rooted exports before releasing the context that owns them.
    exports: Persistent<Object<'static>>,
    context: AsyncContext,
}

impl ScriptModule {
    /// Loads a bundled entry from bytes supplied by the host.
    pub async fn load(
        context: AsyncContext,
        name: &str,
        source: &[u8],
    ) -> std::result::Result<Self, String> {
        let exports = context
            .async_with(async |ctx| {
                let result = async {
                    let (module, initialized) =
                        Module::declare(ctx.clone(), name, source)?.eval()?;
                    initialized.into_future::<()>().await?;
                    Ok(Persistent::save(&ctx, module.namespace()?))
                }
                .await;
                result.catch(&ctx).map_err(|error| error.to_string())
            })
            .await?;
        Ok(Self { exports, context })
    }

    pub(super) async fn check_exports(&self, methods: &[String]) -> Result<(), String> {
        self.context.with(|ctx| {
            let exports = self.exports.clone().restore(&ctx)
                .map_err(|error| error.to_string())?;
            for method in methods {
                exports.get::<_, Function>(method.as_str())
                    .map_err(|_| format!("Missing function export {method}"))?;
            }
            Ok(())
        }).await
    }

    pub(super) async fn http_mode(&self, media_allowed: bool) -> Result<HttpMode, String> {
        self.context.with(|ctx| {
            let exports = self.exports.clone().restore(&ctx).map_err(|error| error.to_string())?;
            let count = |names: &[&str]| names.iter().filter(|name| exports.get::<_, Function>(**name).is_ok()).count();
            let media = count(&["openMedia", "handleControl"]);
            let generic = count(&["handleHttp", "readHttp", "cancelHttp"]);
            match (media, generic) {
                (2, 0) if media_allowed => Ok(HttpMode::Media),
                (2, 0) => Err("HTTP media exports require source.media.read".into()),
                (0, 3) => Ok(HttpMode::Generic),
                _ => Err("HTTP module must export either openMedia/handleControl or handleHttp/readHttp/cancelHttp".into()),
            }
        }).await
    }

    /// Calls a named export with a JSON argument and waits for its result.
    pub async fn call(&self, method: &str, input: &Value, lifecycle: bool, control_id: Option<&str>) -> std::result::Result<Value, String> {
        let json = self
            .context
            .async_with(async |ctx| {
                let result = async {
                    let exports = self.exports.clone().restore(&ctx)?;
                    let value: rquickjs::Value = exports.get(method)?;
                    if lifecycle && value.is_undefined() {
                        return Ok(Some("null".into()));
                    }
                    let function = value.into_function()
                        .ok_or_else(|| rquickjs::Error::new_from_js("export", "function"))?;
                    let input = ctx.json_parse(input.to_string())?;
                    if let Some(id) = control_id {
                        let begin: Function = ctx.globals().get("__monoBeginControl")?;
                        let signal: Object = begin.call((id,))?;
                        let object = input.as_object().ok_or_else(|| rquickjs::Error::new_from_js("control", "object"))?;
                        object.set("signal", signal)?;
                    }
                    let pending: MaybePromise = function.call((input,))?;
                    // A synchronous export can settle a Promise awaited by another call.
                    while ctx.execute_pending_job() {}
                    let value = pending.into_future::<rquickjs::Value>().await?;
                    if lifecycle {
                        Ok(Some("null".into()))
                    } else {
                        ctx.json_stringify(value)?
                            .map(|json| json.to_string())
                            .transpose()
                    }
                }
                .await;
                result.catch(&ctx).map_err(|error| error.to_string())
            })
            .await?;
        let json =
            json.ok_or_else(|| format!("JavaScript export {method} returned no JSON value"))?;
        serde_json::from_str(&json).map_err(|error| error.to_string())
    }
    pub async fn finish_control(&self, id: &str, abort: bool) -> Result<(), String> {
        self.context.with(|ctx| {
            let finish: Function = ctx.globals().get("__monoFinishControl").map_err(|e| e.to_string())?;
            finish.call::<_, ()>((id, abort)).map_err(|e| e.to_string())
        }).await
    }
}
