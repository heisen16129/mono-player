import { desktopCapabilities } from '../../mono-web/src/platform/host/capabilities';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { hostErrorFromResponseCode, isHostErrorCode, type ApiResponse } from '../../mono-web/contracts/src';
import type { RemoteEventPush } from '../../mono-web/contracts/src/remote-event-push';
import { HostCallError } from '../../mono-web/src/plugins/connection/client';
import { getErrorMessage } from '../../mono-web/src/utils/error';
import type { HostClient } from '../../mono-web/src/platform/host/types';

function normalizeNativeHostError(error: unknown): HostCallError {
  if (error instanceof HostCallError) return error;
  if (typeof error === 'object' && error !== null && 'code' in error && isHostErrorCode(error.code)
      && 'message' in error && typeof error.message === 'string') {
    const details = 'details' in error && typeof error.details === 'object' && error.details !== null && !Array.isArray(error.details)
      ? error.details as Record<string, unknown> : undefined;
    return new HostCallError(error.code, error.message, details);
  }
  return new HostCallError('INTERNAL', getErrorMessage(error, 'Mono desktop command failed'));
}

/** Only this adapter knows Tauri command names and native event envelopes. */
export function createDesktopHostClient(native = { invoke, listen }): HostClient {
  async function invokeHost<T>(command: string, args?: Parameters<typeof invoke>[1]): Promise<T> {
    try { return await native.invoke<T>(command, args); }
    catch (error) { throw normalizeNativeHostError(error); }
  }
  return {
    get capabilities() { return desktopCapabilities(isTauri(), typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)); },
    bootstrap: scope => invokeHost('plugin_host_bootstrap', { scope }),
    admitClient: (pluginId, moduleId, packageRevision) => invokeHost('plugin_host_admit_ui', { pluginId, moduleId, packageRevision }),
    readClientResource: ({ pluginId, moduleId, packageRevision, instanceId }, name) =>
      invokeHost('plugin_host_read_ui', { pluginId, moduleId, packageRevision, instanceId, name }),
    ready: (pluginId, instanceId) => invokeHost('plugin_host_ready', { pluginId, instanceId }),
    waiting: (pluginId, instanceId) => invokeHost('plugin_host_waiting', { pluginId, instanceId }),
    stop: (pluginId, instanceId) => invokeHost('plugin_host_stop', { pluginId, instanceId }),
    stopped: (pluginId, instanceId) => invokeHost('plugin_host_stopped', { pluginId, instanceId }),
    async request(identity, request) {
      const response = await invokeHost<ApiResponse>('plugin_host_request', { ...identity, request });
      if (response.code === 1) return response.data;
      throw new HostCallError(hostErrorFromResponseCode(response.code) ?? 'INTERNAL', response.message, response.data ?? undefined);
    },
    cancel: (identity, requestId) => invokeHost('plugin_host_cancel', { ...identity, requestId }),
    async listenRemoteEvents(session, listener) {
      try {
        return await native.listen<RemoteEventPush>(`mono-remote-${session}`, event => {
          if (event.payload.session === session) listener(event.payload);
        });
      } catch (error) { throw normalizeNativeHostError(error); }
    },
    beginReload: instances => invokeHost('plugin_host_reload_begin', { instances }),
    commitReload: token => invokeHost('plugin_host_reload_commit', { token }),
    cancelReload: token => invokeHost('plugin_host_reload_cancel', { token }),
    readProfile: name => invokeHost('plugin_host_profile_read', name === undefined ? undefined : { name }),
    restoreBuiltinConfiguration: () => invokeHost('plugin_host_restore_builtins'),
  };
}
