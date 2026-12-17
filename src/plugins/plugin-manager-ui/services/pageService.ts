import type { FrontendService } from '../../../plugin-host/pages/frontendServices';

export const PLUGIN_MANAGER_PAGE_SERVICE = 'mono.plugin-manager.web.service';

/** Open the existing native panel, without exposing its administrative operations. */
export function createPluginManagerPageService(actions: { available(): boolean; open(): Promise<void> | void }): FrontendService {
  return {
    serviceId: PLUGIN_MANAGER_PAGE_SERVICE,
    version: '1.0.0',
    methods: {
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
