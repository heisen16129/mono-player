//! Compatibility primitives used by existing device login protocols.
use aes::{Aes128, Aes192, Aes256};
use base64::{engine::general_purpose::STANDARD, Engine};
use cbc::cipher::{block_padding::Pkcs7, BlockEncryptMut, KeyIvInit};
use md5::Md5;
use rquickjs::{function::Func, Ctx, Error, Result};
use sha1::Sha1;
use sha2::{Digest, Sha256};

const MAX_BYTES: usize = 1024 * 1024;

pub(super) fn install(ctx: &Ctx<'_>) -> Result<()> {
    let globals = ctx.globals();
    globals.set("monoRandomHex", Func::from(random_hex))?;
    globals.set("monoDigestHex", Func::from(digest_hex))?;
    globals.set("monoEncryptAesCbc", Func::from(encrypt_aes_cbc))?;
    globals.set("monoEncodeUtf8Hex", Func::from(|text: String| encode_hex(text)))?;
    globals.set("monoDecodeUtf8Hex", Func::from(|value: String| {
        String::from_utf8(decode(&value)?).map_err(|_| invalid("Invalid UTF-8"))
    }))?;
    globals.set("monoDecodeBase64Hex", Func::from(|value: String| {
        if value.len() > MAX_BYTES * 2 {
            return Err(invalid("Base64 input exceeds the size limit"));
        }
        STANDARD.decode(value).map(|value| encode_hex(value)).map_err(|_| invalid("Invalid base64"))
    }))?;
    globals.set("monoEncodeBase64Hex", Func::from(|value: String| {
        Ok::<_, Error>(STANDARD.encode(decode(&value)?))
    }))?;
    ctx.eval::<(), _>(include_str!("crypto.js"))
}

fn random_hex(length: usize) -> Result<String> {
    if length > 4096 {
        return Err(invalid("Random byte request exceeds the size limit"));
    }
    let mut bytes = vec![0; length];
    getrandom::fill(&mut bytes).map_err(|_| invalid("System random source is unavailable"))?;
    Ok(encode_hex(bytes))
}

fn digest_hex(algorithm: String, input: String) -> Result<String> {
    let input = decode(&input)?;
    match algorithm.as_str() {
        "md5" => Ok(encode_hex(Md5::digest(input))),
        "sha1" => Ok(encode_hex(Sha1::digest(input))),
        "sha256" => Ok(encode_hex(Sha256::digest(input))),
        _ => Err(invalid("Unsupported digest algorithm")),
    }
}

fn encrypt_aes_cbc(input: String, key: String, iv: String) -> Result<String> {
    let mut input = decode(&input)?;
    let key = decode(&key)?;
    let iv = decode(&iv)?;
    let length = input.len();
    input.resize(length + 16, 0);
    let output = match key.len() {
        16 => cbc::Encryptor::<Aes128>::new_from_slices(&key, &iv)
            .map_err(|_| invalid("Invalid AES key or IV"))?.encrypt_padded_mut::<Pkcs7>(&mut input, length),
        24 => cbc::Encryptor::<Aes192>::new_from_slices(&key, &iv)
            .map_err(|_| invalid("Invalid AES key or IV"))?.encrypt_padded_mut::<Pkcs7>(&mut input, length),
        32 => cbc::Encryptor::<Aes256>::new_from_slices(&key, &iv)
            .map_err(|_| invalid("Invalid AES key or IV"))?.encrypt_padded_mut::<Pkcs7>(&mut input, length),
        _ => return Err(invalid("Invalid AES key size")),
    }.map_err(|_| invalid("AES encryption failed"))?;
    Ok(encode_hex(output))
}

fn decode(value: &str) -> Result<Vec<u8>> {
    if value.len() > MAX_BYTES * 2 {
        return Err(invalid("Input exceeds the size limit"));
    }
    let chunks = value.as_bytes().chunks_exact(2);
    if !chunks.remainder().is_empty() {
        return Err(invalid("Invalid hex input"));
    }
    chunks.map(|pair| {
        let high = char::from(pair[0]).to_digit(16).ok_or_else(|| invalid("Invalid hex input"))?;
        let low = char::from(pair[1]).to_digit(16).ok_or_else(|| invalid("Invalid hex input"))?;
        Ok((high * 16 + low) as u8)
    }).collect()
}

fn invalid(message: &str) -> Error {
    Error::new_from_js_message("crypto input", "crypto result", message)
}

fn encode_hex(bytes: impl AsRef<[u8]>) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let bytes = bytes.as_ref();
    let mut output = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        output.push(char::from(DIGITS[(byte >> 4) as usize]));
        output.push(char::from(DIGITS[(byte & 15) as usize]));
    }
    output
}
