import { usePluginContext } from '../../remote-client/vue';
import type {DesktopLyricsWindow} from '../../../../../mono-desktop/client/contracts/desktop-window';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { currentWindow } from '../../../platform/window/index';
import { defaultDesktopAppearance, loadDesktopAppearance, normalizeDesktopAppearance, subscribeDesktopAppearance, type DesktopAppearance } from '../services/desktopLyricsAppearance';
export function useDesktopLyricsAppearance(width:number,height:number,resize:DesktopLyricsWindow['resize'],resolveSize?: (style: string) => { width: number; height: number }) {
  const ctx = usePluginContext();
  const appearance = ref({ ...defaultDesktopAppearance });
  let unlisten: (()=>void) | undefined;
  let disposed = false;
  let appliedScale: number | undefined;
  let appliedStyle: string | undefined;
  let pending = Promise.resolve();
  function apply(value: DesktopAppearance) {
    pending = pending.catch(() => {}).then(async () => {
      if (disposed) return;
      appearance.value = normalizeDesktopAppearance(value);
      const window = currentWindow;
      await window.setIgnoreCursorEvents(false);
      if(disposed)return;
      if (appliedScale !== appearance.value.scale || appliedStyle !== appearance.value.style) {
        const size = resolveSize?.(appearance.value.style) ?? { width, height };
        await resize({ width: size.width * appearance.value.scale, height: size.height * appearance.value.scale, preserveCenter: appliedScale !== undefined });
        if(!disposed){appliedScale = appearance.value.scale;appliedStyle = appearance.value.style;}
      }
    });
    return pending;
  }
  watch(() => resolveSize?.(appearance.value.style), () => { appliedStyle = undefined; void apply(appearance.value); });
  onMounted(async () => {
    unlisten = await subscribeDesktopAppearance(ctx, value => { void apply(value); });
    if (disposed) { unlisten(); return; }
    await apply(await loadDesktopAppearance(ctx));
  });
  onBeforeUnmount(() => { disposed = true; unlisten?.(); });
  const appearanceStyle = computed(() => ({ opacity: appearance.value.opacity, zoom: appearance.value.scale, width: `${100 / appearance.value.scale}vw`, height: `${100 / appearance.value.scale}vh` }));
  return { appearance, appearanceStyle };
}

