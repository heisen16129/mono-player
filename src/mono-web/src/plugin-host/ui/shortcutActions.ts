import type { Context } from '@deepseek-ai/cordis';
import type { ClientShortcutContract, ShortcutDeclaration } from '../../../contracts/src/shortcut';

import { hostClient } from '../../platform/host';
export const SHORTCUT_SERVICE = 'mono.shortcut-desktop-service';
const CONTRIBUTIONS = 'mono.plugin-actions-host-service';
const extension = 'mono.shortcuts';

interface FrontendShortcut {
  pluginId: string;
  pluginName: string;
  serviceId: string;
  method: string;
  contract: ClientShortcutContract & { shortcut: ShortcutDeclaration };
  invoke(params: unknown): unknown;
}

interface ClientInvocation {
  pluginId: string;
  instanceId: string;
  actionId: string;
  params: unknown;
}

const callbacks = new Map<string, FrontendShortcut>();
const key = (instance: string, id: string) => JSON.stringify([instance, id]);

export function registerFrontendShortcut(ctx: Context, action: FrontendShortcut) {
  if (!hostClient.capabilities.nativeWindows) return () => {};
  const gateway = ctx.get('mono.remote-client');
  if (!gateway) throw Error('Shortcut gateway is unavailable');
  const { id, label, labelKey, icon, iconUrl } = action.contract.shortcut;
  let active = true;
  const pending = gateway.call<{instanceId: string}>(CONTRIBUTIONS, 'registerMethodContribution', {
    extension, id, serviceId: action.serviceId, method: action.method,
    input: action.contract.input ?? { type: 'object', additionalProperties: false },
    metadata: { label, labelKey, icon, iconUrl },
  }).then(async ({ instanceId }) => {
    if (active) callbacks.set(key(instanceId, id), action);
    else await gateway.call(CONTRIBUTIONS, 'unregisterMethodContribution', { extension, id });
    return instanceId;
  });
  void pending.catch(error => { if (active) console.warn('Shortcut registration failed', error); });
  return () => {
    active = false;
    void pending.then(async instance => {
      const address = key(instance, id);
      if (callbacks.get(address) !== action) return;
      callbacks.delete(address);
      await gateway.call(CONTRIBUTIONS, 'unregisterMethodContribution', { extension, id });
    }).catch(() => { /* Retired instances are pruned by the host. */ });
  };
}

export async function invokeClientShortcut(request: ClientInvocation) {
  const action = callbacks.get(key(request.instanceId, request.actionId));
  if (!action || action.pluginId !== request.pluginId) throw Error('Shortcut action is unavailable');
  return action.invoke(request.params);
}
