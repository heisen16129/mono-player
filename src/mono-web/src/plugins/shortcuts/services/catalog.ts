import { computed, shallowRef } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../plugin-manager-ui/events';
import type { GatewayService } from '../../../../contracts/src/gateway';
import type { ShortcutDeclaration } from '../../../../contracts/src/shortcut';
import { invokeClientShortcut, SHORTCUT_SERVICE } from '../../../plugin-host/ui/shortcutActions';
import { translations } from '../../ui-language/translations';
import type { ServiceShortcut } from '../types/shortcuts';

type PublishedAction = {
  pluginId: string;
  pluginName: string;
  serviceId: string;
  method: string;
  input?: Record<string, unknown>;
  shortcut: ShortcutDeclaration;
};

const actions = shallowRef<PublishedAction[]>([]);
export const shortcutEnabled = shallowRef(false);
export async function setShortcutEnabled(enabled: boolean) {
  const client = gateway;
  if (!client) return;
  try { const value = await client.call<boolean>(SHORTCUT_SERVICE, 'setEnabled', { enabled }); if (gateway === client) shortcutEnabled.value = value; } catch(error) { if (gateway === client) catalogError.value = String(error); }
}
export const savedBindings = shallowRef<ServiceShortcut[]>([]);
export const catalogError = shallowRef('');
export const refreshRemote = shallowRef<() => Promise<void>>();
let gateway: GatewayService | undefined;

export const serviceCatalog = computed(() => actions.value.map(action => ({
  ...action,
  kind: 'action' as const,
  acceptsParameters: action.input !== undefined,
  signatures: action.input ? [JSON.stringify(action.input, null, 2)] : [],
  label: action.shortcut.labelKey
    ? translations.scope(action.pluginId).t(action.shortcut.labelKey, action.shortcut.label ?? action.method)
    : action.shortcut.label ?? action.method,
})));

let pendingBindings = Promise.resolve();
function changeBindings(method: string, params: unknown) {
  const client = gateway;
  if (!client) return Promise.reject(Error('Shortcut service is unavailable'));
  const update = pendingBindings.then(async () => {
    const bindings = await client.call<ServiceShortcut[]>(SHORTCUT_SERVICE, method, params);
    if (gateway === client) savedBindings.value = bindings;
  });
  pendingBindings = update.catch(() => {});
  return update;
}
export const updateBindings = (remove: string[], add: Omit<ServiceShortcut, 'id'>[]) =>
  changeBindings('updateBindings', { remove, add });

export async function invokeBinding(binding: ServiceShortcut) {
  if (!gateway) throw Error('Shortcut service is unavailable');
  const result = await gateway.call<{ client: Parameters<typeof invokeClientShortcut>[0] } | null>(
    SHORTCUT_SERVICE, 'invokeBinding', { bindingId: binding.id });
  if (result?.client) await invokeClientShortcut(result.client);
}

export function bindFrontendServices(ctx: Context) {
  const client = ctx['mono.remote-client'];
  gateway = client;
  let revision = 0;
  const load = async () => {
    const request = ++revision;
    try {
      const items = await client.call<PublishedAction[]>(SHORTCUT_SERVICE, 'listActions', {});
      if (gateway !== client || request !== revision) return;
      actions.value = items;
      catalogError.value = '';
    } catch (error) {
      if (gateway === client && request === revision) catalogError.value = String(error);
    }
  };
  refreshRemote.value = load;
  void load();
  void client.call<boolean>(SHORTCUT_SERVICE, 'getEnabled', {}).then(value => { if (gateway === client) shortcutEnabled.value = value; }).catch(error => { if (gateway === client) catalogError.value = String(error); });
  void changeBindings('listBindings', {}).catch(error => { if (gateway === client) catalogError.value = String(error); });
  ctx.on('mono/plugins/catalog-changed', () => { void load(); }, { global: true });
  ctx.effect(() => () => {
    ++revision;
    if (gateway !== client) return;
    gateway = undefined;
    refreshRemote.value = undefined;
    actions.value = [];
    savedBindings.value = [];
    shortcutEnabled.value = false;
    catalogError.value = '';
  });

}
