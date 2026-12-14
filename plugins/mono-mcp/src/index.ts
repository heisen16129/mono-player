import { readConfig } from './config.js';
import { startServer } from './server.js';
import { createStatus } from './status.js';
import type { Context } from './context.js';
import { createCatalog } from './catalog.js';
import { createCalls } from './calls.js';
declare const __MONO_MCP_VERSION__: string;
const serviceId = 'org.mono.mcp.control';
export default {
  inject: ['remote', 'mono.host'],
  async apply(ctx: Context) {
    const config = readConfig((await ctx.get('mono.host').request<{ value: unknown }>('config.get', {})).value);
    const status = createStatus(config.port);
    const calls = createCalls(ctx, config.requestTimeoutMs);
    ctx.effect(() => () => calls.close());
    const catalog = createCatalog(ctx, config.requestTimeoutMs);
    const server = await startServer(config, catalog, calls, __MONO_MCP_VERSION__);
    status.started();
    ctx.effect(() => async () => { status.stopped(); await server.close(); });
    ctx.provide(serviceId, { status: () => status.snapshot(), connection: () => ({ endpoint: status.snapshot().endpoint, accessToken: config.accessToken }), capabilities: () => catalog.read() });
    ctx.remote.expose({ namespace: serviceId, service: serviceId, version: '1.0.0', methods: {
      connection: { input: { type: 'object', properties: {}, additionalProperties: false }, output: { type: 'object', properties: { endpoint: { type: 'string' }, accessToken: { type: 'string' } }, required: ['endpoint', 'accessToken'], additionalProperties: false } },
      capabilities: { input: { type: 'object', properties: {}, additionalProperties: false }, output: { type: 'array', items: { type: 'object' } } },
      status: {
        input: { type: 'object', properties: {}, additionalProperties: false },
        output: { type: 'object', properties: { running: { type: 'boolean' }, endpoint: { type: 'string' }, pid: { type: 'integer' } }, required: ['running', 'endpoint', 'pid'], additionalProperties: false },
      },
    } });
  },
};
