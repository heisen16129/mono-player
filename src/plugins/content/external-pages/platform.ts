import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../ui-plugin-manager/events';
import { listHostPackages } from '../../../services/pluginHostPackages';
import { listHostInstances } from '../../../services/pluginHostBackground';
import type { ExternalPageCatalogHost } from './catalog';
export function externalPageCatalogHost(ctx: Context): ExternalPageCatalogHost {
  return {
    list: () => listHostPackages(ctx),
    listInstances: () => listHostInstances(ctx),
    subscribe: changed => ctx.on('mono/plugins/runtime-changed', changed),
    report: () => console.warn('External plugin pages could not be refreshed'),
  };
}
