import type { Server } from '@modelcontextprotocol/server';
import { listPage, type CatalogItem } from './catalog.js';
import type { createCalls } from './calls.js';
export function registerTools(server: Server, directory: CatalogItem[], calls: ReturnType<typeof createCalls>) {
  const tools = directory.filter(item => item.kind === 'tools');
  server.setRequestHandler('tools/list', request => {
    const page = listPage(tools.map(item => ({
    name: item.entry.name, title: item.entry.title, description: item.entry.description, inputSchema: item.inputSchema,
    })), request.params?.cursor);
    return { tools: page.items, nextCursor: page.nextCursor };
  });
  server.setRequestHandler('tools/call', async (request, context) => {
    const item = tools.find(item => item.entry.name === request.params.name);
    if (!item) return { isError: true, content: [{ type: 'text', text: 'Tool is unavailable or not authorized' }] };
    try {
      const result = await calls.invoke(item, directory, request.params.arguments ?? {}, context.mcpReq.signal);
      return { content: [{ type: 'text', text: JSON.stringify(result ?? null) }] };
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      return { isError: true, content: [{ type: 'text', text: typeof code === 'string' ? `Service call failed: ${code}` : 'Service call failed or was cancelled' }] };
    }
  });
}
