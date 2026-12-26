export const fetcher = (url, options) => fetchWithHeaders(url, options);

export async function fetchWithHeaders(url, options = {}) {
  const { method = 'GET', headers = {}, body } = options;
  if (body !== undefined && typeof body !== 'string') throw new TypeError('HTTP request body must be a string');
  const {status, bytes, headers: responseHeaders = {}} = JSON.parse(await globalThis.httpRequest(String(url), JSON.stringify({
    method,
    headers,
    body,
    binary: true,
  })));
  let pending = true;
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: name => responseHeaders[String(name).toLowerCase()] ?? null },
    body: {
      async cancel() { pending = false; },
      getReader() {
        return {
          async read() {
            if (!pending) return {done: true};
            pending = false;
            return {done: false, value: bytes};
          },
          async cancel() { pending = false; },
          releaseLock() {},
        };
      },
    },
  };
}
