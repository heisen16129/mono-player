function queryString(params = {}) {
  return Object.entries(params).filter(([, value]) => value !== undefined && value !== null)
    .flatMap(([key, value]) => (Array.isArray(value) ? value : [value])
      .map(item => `${encodeURIComponent(key)}=${encodeURIComponent(typeof item === 'object' ? JSON.stringify(item) : String(item))}`)).join('&');
}

// The original scripts use axios's callable/get/post forms. All requests still
// pass through Mono's existing HTTP authorization, timeout and diagnostics.
export default async function request(url, config = {}) {
  if (typeof url === 'object') { config = url; url = config.url; }
  const query = queryString(config.params);
  if (query) url += (url.includes('?') ? '&' : '?') + query;
  const headers = Object.fromEntries(Object.entries(config.headers ?? {}).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)]));
  const options = { method: String(config.method ?? 'GET').toUpperCase(), headers };
  if (config.data !== undefined) {
    options.body = typeof config.data === 'string' ? config.data : JSON.stringify(config.data);
    if (!Object.keys(headers).some(key => key.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  }
  const binary = config.responseType === 'arraybuffer';
  options.binary = binary;
  const response = JSON.parse(await globalThis.httpRequest(String(url), JSON.stringify(options)));
  let data = binary ? new Uint8Array(response.bytes).buffer : response.body;
  if (!binary && config.responseType !== 'text') {
    try { data = JSON.parse(data); } catch { /* Upstream also handles text/JSONP. */ }
  }
  const result = { data, status: response.status, headers: response.headers ?? {}, config };
  if (response.status < 200 || response.status >= 300) {
    throw Object.assign(new Error(`HTTP ${response.status}: ${url}`), { response: result });
  }
  return result;
}
request.get = (url, config) => request(url, { ...config, method: 'GET' });
request.post = (url, data, config) => request(url, { ...config, method: 'POST', data });
