import { gzipSync } from 'node:zlib';

export const controlServiceId = 'org.mono.miot.control';
const methods = ['GET', 'POST', 'DELETE'];
const routePattern = /^\/[a-zA-Z0-9_/-]+$/;

export const requestContract = {
  input: {
    type: 'object',
    properties: {
      method: { type: 'string', enum: methods },
      path: { type: 'string', maxLength: 4096 },
      body: { type: 'string' },
    },
    required: ['method', 'path'],
    additionalProperties: false,
  },
  output: {
    type: 'object',
    properties: {
      status: { type: 'integer', minimum: 100, maximum: 599 },
      body: { type: 'string' },
      encoding: { type: 'string', enum: ['gzip-base64'] },
    },
    required: ['status', 'body'],
    additionalProperties: false,
  },
};

export function exposeControlService(ctx, handle) {
  ctx.provide(controlServiceId, { request: createControlRequest(handle) });
  ctx.remote.expose({
    namespace: controlServiceId,
    service: controlServiceId,
    version: '1.0.0',
    methods: { request: requestContract },
  });
}

export function createControlRequest(handle) {
  return async ({ method, path, body = '' }) => {
    const separator = path.indexOf('?');
    const route = separator === -1 ? path : path.slice(0, separator);
    const query = separator === -1 ? '' : path.slice(separator + 1);
    if (!methods.includes(method) || !routePattern.test(route) || route.startsWith('//') || path.includes('#')) {
      return { status: 400, body: '{"success":false,"error":"无效的音箱请求"}' };
    }
    const songList = method === 'GET' && /^\/playlists\/-?\d+\/songs$/.test(route);
    const start = performance.now();
    if (songList) console.info(`[miot-song-list] ${route} started`);
    const response = await handle({
      method, path: route, query,
      headers: { 'content-type': 'application/json' }, body,
    }).catch(error => {
      if (songList) console.warn(`[miot-song-list] ${route} failed elapsed_ms=${Math.round(performance.now() - start)}`);
      throw error;
    });
    const status = response.statusCode ?? 200;
    const result = String(response.body ?? '');
    if (songList) {
      const compressStart = performance.now();
      console.info(`[miot-song-list] ${route} handled status=${status} elapsed_ms=${Math.round(compressStart - start)} bytes=${Buffer.byteLength(result)}`);
      const body = gzipSync(result).toString('base64');
      console.info(`[miot-song-list] ${route} response ready compress_ms=${Math.round(performance.now() - compressStart)} elapsed_ms=${Math.round(performance.now() - start)}`);
      return { status, body, encoding: 'gzip-base64' };
    }
    return { status, body: result };
  };
}
