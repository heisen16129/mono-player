//! In-process JavaScript engine for host code.

use rquickjs::promise::MaybePromise;
use rquickjs::{
    AsyncContext, AsyncRuntime, CatchResultExt, Function, Module, Object, Persistent, Result,
};
use serde_json::Value;

mod http;
pub use http::install_http;
mod text;
pub use text::install_text_helpers;
mod worker;
pub use worker::ScriptWorker;

/// Creates an independent QuickJS runtime with standard JavaScript built-ins.
pub async fn new_context() -> Result<AsyncContext> {
    let runtime = AsyncRuntime::new()?;
    AsyncContext::full(&runtime).await
}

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

    /// Calls a named export with a JSON argument and waits for its result.
    pub async fn call(&self, method: &str, input: &Value) -> std::result::Result<Value, String> {
        let json = self
            .context
            .async_with(async |ctx| {
                let result = async {
                    let exports = self.exports.clone().restore(&ctx)?;
                    let function: Function = exports.get(method)?;
                    let input = ctx.json_parse(input.to_string())?;
                    let pending: MaybePromise = function.call((input,))?;
                    // A synchronous export can settle a Promise awaited by another call.
                    while ctx.execute_pending_job() {}
                    let value = pending.into_future::<rquickjs::Value>().await?;
                    ctx.json_stringify(value)?
                        .map(|json| json.to_string())
                        .transpose()
                }
                .await;
                result.catch(&ctx).map_err(|error| error.to_string())
            })
            .await?;
        let json =
            json.ok_or_else(|| format!("JavaScript export {method} returned no JSON value"))?;
        serde_json::from_str(&json).map_err(|error| error.to_string())
    }
}
