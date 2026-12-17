import { desktopCapabilities } from './capabilities';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { hostErrorFromResponseCode, type ApiResponse } from '../../../packages/plugin-contracts/src';
import type { RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import { HostCallError } from '../../plugins/connection/client';
import type { HostClient } from './types';

/** Only this adapter knows Tauri command names and native event envelopes. */
export function createDesktopHostClient(native = { invoke, listen }): HostClient {
  return {
    get capabilities() { return desktopCapabilities(isTauri(), typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)); },
    bootstrap: scope => native.invoke('plugin_host_bootstrap', { scope }),
    startPage: (pluginId, mode = 'page') => native.invoke('plugin_host_start_page', {
      pluginId, ...(mode === 'settings' ? { settings: true } : mode === 'preview' ? { preview: true } : {}),
    }),
    startStartupPage: () => native.invoke('plugin_host_start_page', { startup: true }),
    ready: (pluginId, instanceId) => native.invoke('plugin_host_ready', { pluginId, instanceId }),
    waiting: (pluginId, instanceId) => native.invoke('plugin_host_waiting', { pluginId, instanceId }),
    stop: (pluginId, instanceId) => native.invoke('plugin_host_stop', { pluginId, instanceId }),
    stopped: (pluginId, instanceId) => native.invoke('plugin_host_stopped', { pluginId, instanceId }),
    async request(identity, request) {
      const response = await native.invoke<ApiResponse>('plugin_host_request', { ...identity, request });
      if (response.code === 1) return response.data;
      throw new HostCallError(hostErrorFromResponseCode(response.code) ?? 'INTERNAL', response.message, response.data ?? undefined);
    },
    cancel: (identity, requestId) => native.invoke('plugin_host_cancel', { ...identity, requestId }),
    listenLibraryPickerErrors: listener => native.listen<string>("mono:library-picker-error", event => listener(event.payload)),
    listenRemoteEvents: (session, listener) => native.listen<RemoteEventPush>(`mono-remote-${session}`, event => {
      if (event.payload.session === session) listener(event.payload);
    }),
    beginReload: instances => native.invoke('plugin_host_reload_begin', { instances }),
    commitReload: token => native.invoke('plugin_host_reload_commit', { token }),
    cancelReload: token => native.invoke('plugin_host_reload_cancel', { token }),
    readProfile: name => native.invoke('plugin_host_profile_read', name === undefined ? undefined : { name }),
    restoreBuiltinConfiguration: () => native.invoke('plugin_host_restore_builtins'),
  };
}
