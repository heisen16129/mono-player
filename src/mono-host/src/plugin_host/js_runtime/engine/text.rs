use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rquickjs::{function::Func, AsyncContext, Error, Result};
use sha2::{Digest, Sha256};

/// Adds the UTF-8 helpers needed by source scripts to preserve their IDs and cursors.
pub async fn install_text_helpers(context: &AsyncContext) -> Result<()> {
    context
        .with(|ctx| {
            let globals = ctx.globals();
            globals.set("encodeBase64Url", Func::from(encode_base64_url))?;
            globals.set("decodeBase64Url", Func::from(decode_base64_url))?;
            globals.set("sha256Hex", Func::from(sha256_hex))?;
            globals.set("writeDiagnostic", Func::from(|text: String| eprintln!("{text}")))?;
            globals.set("randomUuid", Func::from(|| uuid::Uuid::new_v4().to_string()))?;
            globals.set("utf8ByteLength", Func::from(utf8_byte_length))
        })
        .await
}

fn encode_base64_url(text: String) -> String {
    URL_SAFE_NO_PAD.encode(text)
}

fn decode_base64_url(encoded: String) -> Result<String> {
    let bytes = URL_SAFE_NO_PAD
        .decode(encoded)
        .map_err(|_| Error::new_from_js_message("base64url", "UTF-8", "Invalid base64url text"))?;
    String::from_utf8(bytes)
        .map_err(|_| Error::new_from_js_message("base64url", "UTF-8", "Invalid UTF-8 text"))
}

fn sha256_hex(text: String) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn utf8_byte_length(text: String) -> usize {
    text.len()
}
