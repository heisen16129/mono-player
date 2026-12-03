import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { resolveLocale } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import type { SleepTimerService } from '../../../packages/plugin-contracts/src/sleep-timer';

export function useSleepTimerView(getService: () => SleepTimerService) {
  const state = shallowRef(getService().getSnapshot()), player = usePlayerStore();
  const stop = watch(getService, (service, _old, cleanup) => {
    state.value = service.getSnapshot(); cleanup(service.subscribe(() => { state.value = service.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return { state, presets: [10, 20, 30, 45, 60],
    remaining: computed(() => `${Math.floor(state.value.timer.remainingSeconds / 60)}:${String(state.value.timer.remainingSeconds % 60).padStart(2, '0')}`),
    executeAt: computed(() => state.value.timer.endsAtMs === null ? '' : new Intl.DateTimeFormat(resolveLocale(player.settings.locale), { hour: '2-digit', minute: '2-digit' }).format(new Date(state.value.timer.endsAtMs))),
    progress: computed(() => state.value.timer.totalSeconds <= 0 ? 0 : Math.max(0, Math.min(100, state.value.timer.remainingSeconds / state.value.timer.totalSeconds * 100))),
  };
}
