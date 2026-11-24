import type { Tool } from '@modelcontextprotocol/server';
import type { Context, ProviderIdentity } from './context.js';
export interface CatalogItem {
  kind: 'tools' | 'resources'; serviceId: string; version: string; provider: ProviderIdentity;
  entry: { name: string; title?: string; description: string; method: string; uri?: string; mimeType?: string; params?: Record<string, unknown> };
  inputSchema: Tool['inputSchema']; outputSchema: Record<string, unknown>;
}
interface Page { items: CatalogItem[]; nextCursor: string | null }
export function createCatalog(ctx: Context, timeoutMs: number) {
  return { async read(signal?: AbortSignal): Promise<CatalogItem[]> {
    const result: CatalogItem[] = [];
    let after: string | null = null;
    const seen = new Set<string>();
    do {
      const page: Page = await ctx.get('mono.host').request('services.catalog', { after }, { signal, timeoutMs });
      result.push(...page.items);
      after = page.nextCursor;
      if (after && seen.has(after)) throw Error('MCP catalog cursor did not advance');
      if (after) seen.add(after);
    } while (after);
    return result;
  } };
}

export function listPage<T>(items: T[], cursor?: string) {
  if (cursor !== undefined && !/^(0|[1-9][0-9]{0,5})$/.test(cursor)) throw Error('Invalid catalog cursor');
  const start = cursor === undefined ? 0 : Number(cursor);
  if (start > items.length) throw Error('Catalog changed; refresh the list');
  return { items: items.slice(start), nextCursor: undefined };
}
