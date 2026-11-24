import { controlServiceId } from './control-remote.mjs';
import { createHostStorage } from './host-storage.mjs';
import { startMiotServer } from './server.mjs';
import { createMiotCatalog } from './catalog-v2.mjs';
import { connectMiotMedia } from './media-v2.mjs';
import { createMiotArtwork } from './artwork-v2.mjs';

// The concrete entry supplies the remaining legacy catalog operations.
export function createMiotPlugin(connectOperations) {
  return {
    inject: ['remote', 'mono.host'],
    async apply(ctx) {
      const storage = createHostStorage(ctx.get('mono.host'));
      const catalog = createMiotCatalog(ctx.remote);
      ctx.effect(() => () => catalog.dispose());
      const media = connectMiotMedia(ctx.remote, catalog);
      ctx.effect(() => () => media.close());
      const operations = await connectOperations(ctx, catalog);
      const artwork = createMiotArtwork(ctx.remote, catalog);
      ctx.effect(() => () => artwork.close());
      const mono = { ...operations, ...catalog, media, artwork,
        library: { ...operations.library, ...catalog.library },
        sources: { ...operations.sources, ...catalog.sources },
      };
      const server = await startMiotServer({ mono, storage });
      ctx.effect(() => () => server.shutdown());
      ctx.provide(controlServiceId, { connection: () => ({ origin: server.origin, token: server.token }), request: input => server.request(input) });
      ctx.remote.expose({ namespace: controlServiceId, service: controlServiceId, version: '1.0.0',
        methods: { connection: {
          input: { type: 'object', properties: {}, additionalProperties: false },
          output: { type: 'object', properties: { origin: { type: 'string' }, token: { type: 'string' } },
            required: ['origin', 'token'], additionalProperties: false },
        }, request: {
          input: { type: 'object', properties: {
            method: { type: 'string', enum: ['GET', 'POST', 'DELETE'] },
            path: { type: 'string', minLength: 1, maxLength: 2048 },
            body: { type: 'string', maxLength: 65536 },
          }, required: ['method', 'path'], additionalProperties: false },
          output: { type: 'object', properties: { status: { type: 'integer' }, body: { type: 'string' } },
            required: ['status', 'body'], additionalProperties: false },
        } },
      });
    },
  };
}
