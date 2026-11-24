export const process = { stderr: { write: text => globalThis.writeDiagnostic(text.trimEnd()) } };

export const randomUUID = () => globalThis.randomUuid();

export function createHash() {
  let input;
  return { update(value) { input = value; return this; }, digest() { return globalThis.sha256Hex(input); } };
}

export class URL {
  constructor(value) {
    this.base = globalThis.normalizeHttpUrl(String(value));
    if (!this.base) throw new TypeError('Invalid URL');
    this.protocol = this.base.split(':')[0] + ':';
    this.origin = this.base.split('/').slice(0, 3).join('/');
    this.hostname = this.base.split('/')[2];
    this.pathname = this.base.slice(this.origin.length).split(/[?#]/)[0];
    this.hash = this.base.includes('#') ? '#' : '';
    this.params = new Map();
    this.searchParams = { set: (key, value) => this.params.set(key, value) };
  }
  get search() {
    const query = this.toString().split('#')[0].indexOf('?');
    return query === -1 ? '' : this.toString().split('#')[0].slice(query);
  }
  get href() { return this.toString(); }
  toString() {
    const query = [...this.params].map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    return query ? this.base + (this.base.includes('?') ? '&' : '?') + query : this.base;
  }
}

export const AbortSignal = { timeout: () => undefined, any: () => undefined };

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
class Bytes extends Uint8Array {
  equals(other) { return this.length === other.length && this.every((byte, index) => byte === other[index]); }
  toString(encoding) {
    if (encoding !== 'base64') {
      return decodeURIComponent(Array.from(this, n => '%' + n.toString(16).padStart(2, '0')).join(''));
    }
    let result = '';
    for (let i = 0; i < this.length; i += 3) {
      const a = this[i], b = this[i + 1] ?? 0, c = this[i + 2] ?? 0;
      result += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)];
      result += i + 1 < this.length ? alphabet[((b & 15) << 2) | (c >> 6)] : '=';
      result += i + 2 < this.length ? alphabet[c & 63] : '=';
    }
    return result;
  }
}
export const Buffer = {
  byteLength: text => globalThis.utf8ByteLength(text),
  from(value, encoding) {
    if (typeof value !== 'string') return new Bytes(value);
    return { toString: () => encoding === 'base64url' ? globalThis.decodeBase64Url(value) : globalThis.encodeBase64Url(value) };
  },
  concat(chunks, size) {
    const result = new Bytes(size);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
    return result;
  },
};
