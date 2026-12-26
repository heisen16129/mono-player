import { onScopeDispose, watch } from 'vue';

const ROOT_CLASS = 'lyrics-desktop-transparent';

export function useLyricsWindowTransparency(enabled: () => boolean) {
  const stop = watch(
    enabled,
    (value) => {
      document.documentElement.classList.toggle(ROOT_CLASS, value);
    },
    { immediate: true, flush: 'sync' },
  );

  onScopeDispose(() => {
    stop();
    document.documentElement.classList.remove(ROOT_CLASS);
  });
}
