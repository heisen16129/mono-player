import type { Server } from '@modelcontextprotocol/server';
import { listPage, type CatalogItem } from './catalog.js';
import type { createCalls } from './calls.js';
export function registerResources(server: Server, directory: CatalogItem[], calls: ReturnType<typeof createCalls>) {
  const resources = directory.filter(item => item.kind === 'resources');
  server.setRequestHandler('resources/list', request => {
    const page = listPage(resources.map(item => ({
    uri: item.entry.uri!, name: item.entry.name, description: item.entry.description, mimeType: item.entry.mimeType,
    })), request.params?.cursor);
    return { resources: page.items, nextCursor: page.nextCursor };
  });
  server.setRequestHandler('resources/read', async (request, context) => {
    const item = resources.find(item => item.entry.uri === request.params.uri);
    if (!item) throw Error('Resource is unavailable or not authorized');
    try {
      const value = await calls.invoke(item, directory, item.entry.params ?? {}, context.mcpReq.signal);
      return { contents: [{ uri: item.entry.uri!, mimeType: 'application/json', text: JSON.stringify(value ?? null) }] };
    } catch { throw Error('Resource read failed or was cancelled'); }
  });
}
