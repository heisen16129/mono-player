import { ref, readonly } from 'vue';
import type { RemoteContext } from '../../remote-client/service';
import type {} from '../../../../packages/plugin-contracts/src/settings-remote';
import settings from '../settings.json';

type CoverSource = 'thumbnail' | 'original';
type TrackListSettings = { showTrackNumbers: boolean; trackListCoverSource: CoverSource };

export async function createTrackNumberSettings(ctx: RemoteContext) {
  const namespace = settings.namespace;
  const show = ref(settings.defaults.showTrackNumbers);
  const coverSource = ref<CoverSource>('thumbnail');
  const remote = await ctx.remote.$mount({ namespace: 'mono.settings-host-service', methods: ['read', 'update'], events: ['changed'] });
  let active = true;
  let revision = 0;
  let writes = Promise.resolve();
  ctx.effect(() => () => { active = false; });
  async function load() {
    const request = ++revision;
    const value = await remote.read<TrackListSettings>({ namespace });
    if (active && request === revision) apply(value);
  }
  function apply(value: TrackListSettings) {
    show.value = value.showTrackNumbers;
    coverSource.value = value.trackListCoverSource;
  }
  function save(patch: Partial<TrackListSettings>) {
    const saved = writes.then(async () => {
      if (!active) return;
      const value = await remote.update<TrackListSettings>({ namespace, patch });
      if (active) { ++revision; apply(value); }
    });
    writes = saved.catch(() => {});
    return saved;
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
    coverSource: readonly(coverSource),
    set: (enabled: boolean) => save({ showTrackNumbers: enabled }),
    setCoverSource: (source: CoverSource) => save({ trackListCoverSource: source }),
  };
}
