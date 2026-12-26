import { onScopeDispose } from 'vue';

const SCROLL_DURATION = 800;

export function useFixedDurationScroll() {
  let stopAnimation = () => {};

  function scrollTo(scroller: HTMLElement, top: number) {
    stopAnimation();
    const start = scroller.scrollTop;
    const target = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
    if (start === target) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scroller.scrollTo({ top: target, behavior: 'instant' });
      return;
    }

    const started = performance.now();
    let frame: number;
    const stop = () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('wheel', stop);
      scroller.removeEventListener('pointerdown', stop);
      scroller.removeEventListener('keydown', stop);
      stopAnimation = () => {};
    };
    stopAnimation = stop;
    scroller.addEventListener('wheel', stop, { passive: true });
    scroller.addEventListener('pointerdown', stop);
    scroller.addEventListener('keydown', stop);

    function step(now: number) {
      const progress = Math.min(1, (now - started) / SCROLL_DURATION);
      const eased = 1 - (1 - progress) ** 3;
      scroller.scrollTo({ top: start + (target - start) * eased, behavior: 'instant' });
      if (progress < 1) frame = requestAnimationFrame(step);
      else stop();
    }
    frame = requestAnimationFrame(step);
  }

  function scrollIntoView(scroller: HTMLElement | null | undefined, element: HTMLElement | null | undefined) {
    if (!scroller || !element) return;
    const bounds = element.getBoundingClientRect();
    const top = scroller.scrollTop + bounds.top - scroller.getBoundingClientRect().top - scroller.clientTop
      - (scroller.clientHeight - bounds.height) / 2;
    scrollTo(scroller, top);
  }

  onScopeDispose(() => stopAnimation());
  return { scrollTo, scrollIntoView, cancel: () => stopAnimation() };
}
