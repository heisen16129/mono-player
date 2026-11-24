import { createServer } from 'node:http';
import { createMcpHandler, Server } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { authorize } from './auth.js';
import { readBody } from './body.js';
import { registerTools } from './tools.js';
import { registerResources } from './resources.js';
import type { createCatalog } from './catalog.js';
import type { createCalls } from './calls.js';
import type { McpConfig } from './config.js';

export async function startServer(config: McpConfig, catalog: ReturnType<typeof createCatalog>, calls: ReturnType<typeof createCalls>) {
  let active = true, running = 0;
  const handler = createMcpHandler(async request => {
    const directory = await catalog.read(request.requestInfo?.signal);
    await calls.reconcile(directory);
    const server = new Server({ name: 'org.mono.mcp', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } });
    registerTools(server, directory, calls);
    registerResources(server, directory, calls);
    return server;
  }, { legacy: 'stateless', responseMode: 'auto' });
  const handle = toNodeHandler(handler);
  const http = createServer((request, response) => {
    if (!active) { response.writeHead(503).end(); return; }
    if (request.url !== '/mcp') { response.writeHead(404).end(); return; }
    if (!authorize(request, response, config.accessToken, config.port)) return;
    if (running >= 8) { response.writeHead(503, { 'Retry-After': '1' }).end(); return; }
    running++;
    let released = false;
    const timer = setTimeout(() => { response.destroy(); }, config.requestTimeoutMs);
    const release = () => { if (released) return; released = true; running--; clearTimeout(timer); };
    response.once('close', release);
    response.once('finish', release);
    void (async () => {
      if (request.method !== 'POST') { await handle(request, response); return; }
      let body: unknown;
      try { body = await readBody(request); }
      catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
        return;
      }
      await handle(request, response, body);
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500).end(); else response.destroy();
    });
  });
  http.requestTimeout = config.requestTimeoutMs;
  http.headersTimeout = Math.min(10000, config.requestTimeoutMs);
  http.maxConnections = 40;
  http.keepAliveTimeout = 1000;
  try {
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(config.port, '127.0.0.1', () => { http.removeListener('error', reject); resolve(); });
    });
  } catch (error) { await handler.close(); throw error; }
  http.on('error', () => { console.error('[mono-mcp] HTTP listener error'); });
  let closing: Promise<void> | undefined;
  return { close() {
    if (closing) return closing;
    active = false;
    closing = (async () => {
      const stopped = new Promise<void>(resolve => http.close(() => resolve()));
      http.closeAllConnections();
      await handler.close();
      await stopped;
    })();
    return closing;
  } };
}
