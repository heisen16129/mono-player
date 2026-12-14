import type { Server, Tool } from '@modelcontextprotocol/server';
import { listPage, type CatalogItem } from './catalog.js';
import type { createCalls } from './calls.js';
function objectOutput(item: CatalogItem): Tool['outputSchema'] | undefined {
  // MCP structuredContent is an object. Leave arrays, nullable and scalar
  // results in the standard text content rather than publishing a false schema.
  return item.outputSchema?.type === 'object' ? item.outputSchema as Tool['outputSchema'] : undefined;
}

export function registerTools(server: Server, directory: CatalogItem[], calls: ReturnType<typeof createCalls>) {
  const tools = directory.filter(item => item.kind === 'tools');
  server.setRequestHandler('tools/list', request => {
    const page = listPage(tools.map(item => ({
      name: item.entry.name, title: item.entry.title, description: item.entry.description, inputSchema: item.inputSchema,
      outputSchema: objectOutput(item),
    })), request.params?.cursor);
    return { tools: page.items, nextCursor: page.nextCursor };
  });
  server.setRequestHandler('tools/call', async (request, context) => {
    const item = tools.find(item => item.entry.name === request.params.name);
    if (!item) return { isError: true, content: [{ type: 'text', text: 'Tool is unavailable or not authorized' }] };
    try {
      const result = await calls.invoke(item, directory, request.params.arguments ?? {}, context.mcpReq.signal);
      // The current source broker already serializes the aggregated search result.
      const sourceSearch = item.serviceId === 'mono.music-source-host-service' && item.entry.method === 'search';
      const text = sourceSearch && typeof result === 'string' ? result : JSON.stringify(result ?? null);
      const content = [{ type: 'text' as const, text }];
      if (objectOutput(item) && result && typeof result === 'object' && !Array.isArray(result)) {
        return { content, structuredContent: result as Record<string, unknown> };
      }
      return { content };
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      return { isError: true, content: [{ type: 'text', text: typeof code === 'string' ? `Service call failed: ${code}` : 'Service call failed or was cancelled' }] };
    }
  });
}
