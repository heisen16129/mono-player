import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../plugin-manager-ui/events';
import { listHostPackages } from '../../../plugin-host/package-management/packages';
import { listHostInstances } from '../../../plugin-host/runtime-management/background';
import type { ExternalPageCatalogHost } from './catalog';
import { getReplacementChoices } from '../replacementChoices';
export function externalPageCatalogHost(ctx: Context): ExternalPageCatalogHost {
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
    listInstances: () => listHostInstances(ctx),
    subscribe: changed => ctx.on('mono/plugins/catalog-changed', changed),
    subscribeInstances: changed => ctx.on('mono/plugins/runtime-changed', changed),
    report: () => console.warn('External plugin pages could not be refreshed'),
  };
}
