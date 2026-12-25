(() => {
  // The Xiaomi adapter uses the binary helpers from its original QuickJS host.
  const toHex = value => typeof value === 'string'
    ? monoEncodeUtf8Hex(value)
    : value._hex ?? Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');
  const toBytes = value => {
    const hex = toHex(value);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return bytes;
  };
  const binary = hex => ({
    _hex: hex,
    length: hex.length / 2,
    toString(encoding = 'utf8') {
      if (encoding === 'hex') return hex;
      return encoding === 'base64' ? monoEncodeBase64Hex(hex) : monoDecodeUtf8Hex(hex);
    },
  });

  function rc4(key, value) {
    key = toBytes(key);
    const input = toBytes(value);
    if (!key.length || key.length > 256) throw new TypeError('Invalid RC4 key size');
    const state = Array.from({ length: 256 }, (_, i) => i);
    let j = 0;
    for (let i = 0; i < 256; i++) {
      j = (j + state[i] + key[i % key.length]) & 255;
      [state[i], state[j]] = [state[j], state[i]];
    }
    const output = new Uint8Array(input.length);
    let i = 0;
    j = 0;
    for (let n = 0; n < input.length; n++) {
      i = (i + 1) & 255;
      j = (j + state[i]) & 255;
      [state[i], state[j]] = [state[j], state[i]];
      output[n] = input[n] ^ state[(state[i] + state[j]) & 255];
    }
    return binary(toHex(output));
  }

  globalThis.crypto = {
    randomBytes: length => binary(monoRandomHex(length)),
    randomUUID: globalThis.randomUuid,
    md5: input => monoDigestHex('md5', toHex(input)),
    sha1: input => monoDigestHex('sha1', toHex(input)),
    sha256Bytes: input => binary(monoDigestHex('sha256', toHex(input))),
    aesEncrypt(input, mode, key, iv) {
      if (mode !== 'cbc') throw new TypeError('Unsupported AES mode');
      return binary(monoEncryptAesCbc(toHex(input), toHex(key), toHex(iv)));
    },
    rc4,
  };
  globalThis.__go_buffer_from = (value, encoding) => {
    if (encoding === 'hex') return value;
    return encoding === 'base64' ? monoDecodeBase64Hex(value) : monoEncodeUtf8Hex(value);
  };
  globalThis.__go_buffer_to_string = (hex, encoding) => binary(hex).toString(encoding);
  globalThis.atob = value => {
    const bytes = toBytes(binary(monoDecodeBase64Hex(value)));
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return text;
  };
  globalThis.btoa = value => {
    const bytes = new Uint8Array(value.length);
    for (let i = 0; i < bytes.length; i++) {
      const code = value.charCodeAt(i);
      if (code > 255) throw new TypeError('Invalid binary string');
      bytes[i] = code;
    }
    return monoEncodeBase64Hex(toHex(bytes));
  };
})();
