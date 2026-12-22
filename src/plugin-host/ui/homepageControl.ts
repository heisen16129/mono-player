import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { getReplacementChoices, type HomepageState } from '../../plugins/content/replacementChoices';
import type { InterfaceSwitchRequest } from '../../plugins/content/external-pages/catalog';

const service = 'mono.interface-switch-host-service';
let gateway: GatewayService | undefined;
let pending: Promise<void> | undefined;

export function bindHomepageControl(client: GatewayService) {
  const lifetime = new AbortController();
  gateway = client;
  async function sync() {
    while (!lifetime.signal.aborted) {
      let subscription;
      try {
        subscription = await client.subscribe(service, 'homepageChanged', state => {
          if (!lifetime.signal.aborted) getReplacementChoices().apply(state as HomepageState);
        }, { signal: lifetime.signal });
        await loadHomepage();
        await subscription.done;
      } catch (error) {
        if (!lifetime.signal.aborted) console.warn('Homepage synchronization failed', error);
      } finally {
        await subscription?.close().catch(() => {});
      }
      if (!lifetime.signal.aborted) await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  void sync();
  return () => {
    lifetime.abort();
    if (gateway === client) { gateway = undefined; pending = undefined; }
  };
}

export function loadHomepage() {
  const client = gateway;
  if (!client) return Promise.reject(Error('主页管理未就绪'));
  return pending ??= (async () => {
    const choices = getReplacementChoices();
    const legacy = choices.readLegacy();
    const state = await client.call<HomepageState>(service, legacy ? 'migrateHomepage' : 'getState', legacy ?? {}, { timeoutMs: 2500 });
    if (gateway !== client) return;
    choices.apply(state);
    if (legacy) choices.clearLegacy();
  })().finally(() => { if (gateway === client) pending = undefined; });
}

async function changeHomepage(method: string, params: unknown) {
  const client = gateway;
  if (!client) throw Error('主页管理未就绪');
  const state = await client.call<HomepageState>(service, method, params);
  if (gateway === client) getReplacementChoices().apply(state);
}

export async function toggleClientHomepage(request: InterfaceSwitchRequest, isCurrent: () => boolean) {
  await loadHomepage();
  if (!isCurrent()) throw Error('Client homepage actions are unavailable');
  await changeHomepage('toggleHomepage', {
    target: { pluginId: request.pluginId, slotId: request.slotId },
    packageRevision: request.revision,
  });
}

export async function restoreDefaultHomepage(expectedPluginId?: string) {
  await loadHomepage();
  await changeHomepage('restoreDefaultHomepage', expectedPluginId ? { expectedPluginId } : {});
}
