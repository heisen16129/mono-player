import type { CoreSources, SourceProvider } from '../../../packages/plugin-contracts/src/sources';
export interface SourceCatalog { music: SourceProvider[]; lyrics: SourceProvider[] }
export interface SourcesService extends CoreSources {
  catalog: { getSnapshot(): SourceCatalog; subscribe(listener: () => void): () => void };
}
