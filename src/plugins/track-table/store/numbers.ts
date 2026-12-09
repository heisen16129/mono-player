import { ref, readonly } from 'vue';
import type { RemoteContext } from '../../remote-client/service';
import type {} from '../../../../packages/plugin-contracts/src/settings-remote';
import settings from '../settings.json';

export async function createTrackNumberSettings(ctx: RemoteContext) {
  const namespace = settings.namespace;
  const show = ref(settings.defaults.showTrackNumbers);
  const remote = await ctx.remote.$mount({ namespace: 'mono.settings-host-service', methods: ['read', 'update'], events: ['changed'] });
  let active = true;
  let revision = 0;
  let writes = Promise.resolve();
  ctx.effect(() => () => { active = false; });
  async function load() {
    const request = ++revision;
    const value = await remote.read<{ showTrackNumbers: boolean }>({ namespace });
    if (active && request === revision) show.value = value.showTrackNumbers;
  }
  const subscription = await remote.$subscribe('changed', event => {
    if (active && (event as { namespace: string }).namespace === namespace) {
      void load().catch(console.warn);
    }
  });
  ctx.effect(() => () => { void subscription.close().catch(console.warn); });
  void subscription.done.catch(error => { if (active) console.warn(error); });
  await load();
  return {
    show: readonly(show),
    set(enabled: boolean) {
      const saved = writes.then(async () => {
        if (!active) return;
        const value = await remote.update<{showTrackNumbers: boolean}>({ namespace, patch: { showTrackNumbers: enabled } });
        if (active) {
          ++revision;
          show.value = value.showTrackNumbers;
        }
      });
      writes = saved.catch(() => {});
      return saved;
    },
  };
}
