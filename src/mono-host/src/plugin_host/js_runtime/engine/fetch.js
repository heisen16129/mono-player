(() => {
  const decode = value => {
    value = value.replace(/\+/g, ' ');
    try { return decodeURIComponent(value); } catch { return value; }
  };
  const encode = value => encodeURIComponent(value).replace(/%20/g, '+');

  class SearchParams {
    #entries = [];
    constructor(value = '') {
      if (typeof value === 'string') {
        for (const part of value.replace(/^\?/, '').split('&')) {
          if (!part) continue;
          const index = part.indexOf('=');
          this.append(decode(index < 0 ? part : part.slice(0, index)),
            index < 0 ? '' : decode(part.slice(index + 1)));
        }
      } else {
        const entries = Symbol.iterator in Object(value) ? value : Object.entries(value);
        for (const [name, item] of entries) this.append(name, item);
      }
    }
    append(name, value) { this.#entries.push([String(name), String(value)]); }
    get(name) { return this.#entries.find(([key]) => key === String(name))?.[1] ?? null; }
    has(name) { return this.get(name) !== null; }
    delete(name) { this.#entries = this.#entries.filter(([key]) => key !== String(name)); }
    set(name, value) {
      name = String(name);
      const index = this.#entries.findIndex(([key]) => key === name);
      this.delete(name);
      this.#entries.splice(index < 0 ? this.#entries.length : index, 0, [name, String(value)]);
    }
    entries() { return this.#entries[Symbol.iterator](); }
    [Symbol.iterator]() { return this.entries(); }
    toString() { return this.#entries.map(([name, value]) => encode(name) + '=' + encode(value)).join('&'); }
  }

  class URL {
    #rawQuery;
    #originalQuery;
    constructor(input, base) {
      const { query, ...parts } = JSON.parse(monoParseUrl(String(input), base === undefined ? undefined : String(base)));
      Object.assign(this, parts);
      this.search = query;
    }
    get search() {
      const encoded = String(this.searchParams);
      const query = encoded === this.#originalQuery ? this.#rawQuery : encoded;
      return query ? '?' + query : '';
    }
    set search(query) {
      this.#rawQuery = String(query).replace(/^\?/, '');
      this.searchParams = new SearchParams(this.#rawQuery);
      this.#originalQuery = String(this.searchParams);
    }
    get href() {
      const authority = this.username || this.password
        ? this.username + (this.password ? ':' + this.password : '') + '@' : '';
      return this.protocol + '//' + authority + this.host + this.pathname + this.search + this.hash;
    }
    toString() { return this.href; }
  }

  function headersOf(values = {}, cookies = []) {
    const headers = Object.create(null);
    for (const [key, value] of Object.entries(values)) {
      if (value != null) headers[key.toLowerCase()] = String(value);
    }
    Object.defineProperties(headers, {
      get: { value: key => headers[String(key).toLowerCase()] ?? null },
      has: { value: key => headers[String(key).toLowerCase()] !== undefined },
      set: { value: (key, value) => { headers[String(key).toLowerCase()] = String(value); } },
      delete: { value: key => { delete headers[String(key).toLowerCase()]; } },
      getSetCookie: { value: () => cookies.slice() },
    });
    return headers;
  }

  function response(result, url) {
    const bytes = Uint8Array.from(result.bytes);
    const text = async () => {
      const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      return monoDecodeUtf8Hex(hex);
    };
    return {
      status: result.status,
      ok: result.status >= 200 && result.status < 300,
      headers: headersOf({ ...result.headers, location: result.location }, result.setCookies),
      url: url.href,
      arrayBuffer: async () => bytes.slice().buffer,
      json: async () => JSON.parse(await text()),
      text,
    };
  }

  class AbortController {
    #listeners = new Set();
    signal = {
      aborted: false,
      reason: undefined,
      addEventListener: (type, listener) => { if (type === 'abort') this.#listeners.add(listener); },
      removeEventListener: (type, listener) => { if (type === 'abort') this.#listeners.delete(listener); },
    };
    abort(reason = new Error("Request aborted")) {
      if (this.signal.aborted) return;
      this.signal.aborted = true;
      this.signal.reason = reason;
      for (const listener of this.#listeners) listener({ type: "abort", target: this.signal });
      this.#listeners.clear();
    }
  }

  const cancelHttp = globalThis.__monoHttpCancel;
  delete globalThis.__monoHttpCancel;
  function httpFailure(code, message) {
    const error = new Error(message);
    error.code = code;
    error.name = code === 'TIMEOUT' ? 'TimeoutError' : code === 'CANCELLED' ? 'AbortError' : 'Error';
    return error;
  }
  async function request(url, options, id, signal) {
    const headers = headersOf(options.headers);
    const configured = headers.get('x-fetch-timeout-ms');
    const timeout = configured === null ? 6000 : Number(configured);
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000)
      throw httpFailure('INVALID_ARGUMENT', 'HTTP timeout must be between 1 and 120000 ms');
    const deadline = performance.now() + timeout;
    const manual = headers.has('x-fetch-no-redirect') || options.redirect === 'manual';
    headers.delete('x-fetch-timeout-ms');
    headers.delete('x-fetch-no-redirect');
    let method = options.method?.toUpperCase() ?? 'GET';
    let body = options.body == null ? undefined : String(options.body);
    for (let redirects = 0; redirects <= 10; redirects++) {
      if (signal?.aborted) throw httpFailure('CANCELLED', 'HTTP request cancelled');
      const remaining = Math.floor(deadline - performance.now());
      if (remaining < 1) throw httpFailure('TIMEOUT', 'HTTP request timed out');
      const result = JSON.parse(await httpRequest(url.href, JSON.stringify({
        method, headers, body, binary: true, timeout_ms: remaining,
      }), id));
      if (signal?.aborted) throw httpFailure('CANCELLED', 'HTTP request cancelled');
      if (performance.now() >= deadline) throw httpFailure('TIMEOUT', 'HTTP request timed out');
      if (!result.location || ![301, 302, 303, 307, 308].includes(result.status) || manual) return response(result, url);
      if (options.redirect === 'error') throw new Error('Redirect is not allowed');
      const target = new URL(result.location, url);
      if (target.origin !== url.origin) {
        headers.delete('authorization');
        headers.delete('cookie');
      }
      if ((result.status === 303 && method !== 'HEAD') || ([301, 302].includes(result.status) && method === 'POST')) {
        method = 'GET';
        body = undefined;
        headers.delete('content-type');
      }
      url = target;
    }
    throw new Error('Too many HTTP redirects');
  }

  globalThis.URL = URL;
  globalThis.URLSearchParams = SearchParams;
  globalThis.AbortController = AbortController;
  // The HTTP carrier creates a private signal for each cancellable GET.
  // Native cancellation does not enqueue a second public script invocation.
  const controls = new Map();
  globalThis.__monoBeginControl = id => {
    const controller = new AbortController();
    controls.set(id, controller);
    return controller.signal;
  };
  globalThis.__monoFinishControl = (id, abort) => {
    const controller = controls.get(id);
    controls.delete(id);
    if (abort) controller?.abort(httpFailure('CANCELLED', 'HTTP request cancelled'));
  };
  globalThis.performance ??= { now: globalThis.monoMonotonicMs };
  globalThis.console ??= { log() {}, info() {}, warn() {}, error() {}, debug() {} };
  globalThis.fetch = async (input, options = {}) => {
    const signal = options.signal;
    const url = new URL(input);
    const id = randomUuid();
    if (signal?.aborted) throw httpFailure('CANCELLED', 'HTTP request cancelled');
    const abort = () => cancelHttp(id);
    signal?.addEventListener('abort', abort);
    try { return await request(url, options, id, signal); }
    finally { signal?.removeEventListener('abort', abort); }
  };
})();
