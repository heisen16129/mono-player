import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../plugin-manager-ui/events';
import { listHostPackages } from '../../../plugin-host/package-management/packages';
import { listHostInstances } from '../../../plugin-host/runtime-management/background';
import type { ExternalPageCatalogHost } from './catalog';
export function externalPageCatalogHost(ctx: Context): ExternalPageCatalogHost {
  return {
    list: () => listHostPackages(ctx),
    listInstances: () => listHostInstances(ctx),
    subscribe: changed => ctx.on('mono/plugins/runtime-changed', changed),
    report: () => console.warn('External plugin pages could not be refreshed'),
  };
}
