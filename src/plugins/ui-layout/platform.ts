import type { PanelEnvironment } from './panel';

export function browserPanelEnvironment(): PanelEnvironment | undefined {
  if (typeof window === 'undefined') return;
  return {
    now: () => performance.now(),
    reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    requestFrame: callback => window.requestAnimationFrame(callback),
    cancelFrame: id => window.cancelAnimationFrame(id),
    listenDrag(onMove, finish) {
      const move = (event: PointerEvent) => onMove(event.clientX);
      document.body.classList.add('is-resizing-library-panel');
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', finish, { once: true });
      window.addEventListener('pointercancel', finish, { once: true });
      return () => {
        document.body.classList.remove('is-resizing-library-panel');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
      };
    },
  };
}
