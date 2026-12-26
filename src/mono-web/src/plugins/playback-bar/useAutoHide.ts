import { onScopeDispose, ref, watch, type Ref } from 'vue';

export function usePlaybackBarAutoHide(enabled: Readonly<Ref<boolean>>) {
  const hidden = ref(false), handleLit = ref(false);
  let hideTimer: ReturnType<typeof setTimeout> | undefined, dimTimer: ReturnType<typeof setTimeout> | undefined;
  let pointerInside = false, handleHovered = false, revealUntil = 0;
  function reveal() {
    clearTimeout(hideTimer); clearTimeout(dimTimer);
    handleLit.value = false; hidden.value = false;
  }
  function scheduleHide(delay: number) {
    clearTimeout(hideTimer);
    if (!enabled.value || pointerInside || handleHovered) return;
    hideTimer = setTimeout(() => {
      hidden.value = true; handleLit.value = true;
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => { handleLit.value = false; }, 900);
    }, Math.max(delay, revealUntil - performance.now()));
  }
  function setHovered(hovered: boolean) {
    pointerInside = hovered;
    if (hovered) reveal(); else scheduleHide(70);
  }
  function wake() {
    revealUntil = performance.now() + 900;
    reveal(); scheduleHide(900);
  }
  function enterHandle() { handleHovered = true; wake(); }
  function leaveHandle() { handleHovered = false; scheduleHide(70); }
  watch(enabled, () => {
    handleHovered = false; revealUntil = 0;
    reveal(); scheduleHide(520);
  }, { immediate: true });
  onScopeDispose(() => { clearTimeout(hideTimer); clearTimeout(dimTimer); });
  return { hidden, handleLit, setHovered, wake, enterHandle, leaveHandle };
}
