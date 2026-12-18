import type { FrontendService } from '../../../plugin-host/pages/frontendServices';
import type { OpenPackageRequest } from './preview';

export const PLUGIN_MANAGER_PAGE_SERVICE = 'mono.plugin-manager.web.service';

/** Open the panel or the caller's page, without exposing installation or other administration. */
export function createPluginManagerPageService(actions: {
  available(): boolean;
  open(): Promise<void> | void;
  openPackage?(request: OpenPackageRequest): Promise<void> | void;
}): FrontendService {
  return {
    serviceId: PLUGIN_MANAGER_PAGE_SERVICE,
    version: '1.1.0',
    methods: {
      ...(actions.openPackage ? {
        openPackage: {
          input: { type: 'object', properties: { pageId: { type: 'string', minLength: 1, maxLength: 128 } },
            required: ['pageId'], additionalProperties: false },
          output: { type: 'null' },
          permissions: [],
          async invoke(params, caller, isLive) {
            if (!isLive()) throw { code: 'PLUGIN_DISABLED' };
            const input = params as { pageId?: unknown } | null;
            if (!input || typeof input !== 'object' || Array.isArray(input) ||
                Object.keys(input).join(',') !== 'pageId' || typeof input.pageId !== 'string' ||
                !/^[a-zA-Z0-9_.-]{1,128}$/.test(input.pageId)) throw { code: 'INVALID_ARGUMENT' };
            if (!actions.available()) throw { code: 'NOT_FOUND' };
            await actions.openPackage!({ pluginId: caller.pluginId, pageId: input.pageId, revision: caller.revision });
            return null;
          },
        },
      } satisfies FrontendService['methods'] : {}),
      open: {
        input: { type: 'object', additionalProperties: false },
        output: { type: 'null' },
        permissions: [],
        async invoke(params, _caller, isLive) {
          if (!isLive()) throw { code: 'PLUGIN_DISABLED' };
          if (!params || typeof params !== 'object' || Array.isArray(params) || Object.keys(params).length) {
            throw { code: 'INVALID_ARGUMENT' };
          }
          if (!actions.available()) throw { code: 'NOT_FOUND' };
          await actions.open();
          return null;
        },
      },
    },
  };
}
