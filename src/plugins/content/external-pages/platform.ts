import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../plugin-manager-ui/events';
import { listHostPackages } from '../../../plugin-host/package-management/packages';
import type {} from '../../../plugin-host/runtime-management/instances';
import type { ExternalPageCatalogHost } from './catalog';
import { getReplacementChoices } from '../replacementChoices';
export function externalPageCatalogHost(ctx: Context): ExternalPageCatalogHost {
  // Desktop lyrics shares this catalog but has no app-session instance service.
  const instances = ctx.get('mono.runtime-instances');
  let pending: ReturnType<typeof listHostPackages> | undefined;
  ctx.effect(() => ctx.on('mono/plugins/catalog-changed', () => { pending = undefined; }));
  return {
    choices: getReplacementChoices(),
    list: () => {
      if (pending) return pending;
      const request = listHostPackages(ctx).finally(() => {
        if (pending === request) pending = undefined;
      });
      return pending = request;
    },
    getInstances: instances?.getSnapshot,
    subscribe: changed => ctx.on('mono/plugins/catalog-changed', changed),
    subscribeInstances: instances?.subscribe,
    report: () => console.warn('External plugin pages could not be refreshed'),
  };
}
