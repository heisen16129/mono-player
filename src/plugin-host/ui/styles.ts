import type { Context } from '@deepseek-ai/cordis';

/** Feature-owned global styles, ordered independently of plugin activation order. */
export function registerPluginStyles(ctx: Context, styles: readonly { css: string; order: number }[]) {
  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {};
    const elements = styles.map(({ css, order }) => {
      const element = document.createElement('style');
      element.dataset.monoStyleOrder = String(order);
      element.textContent = css;
      const next = [...document.head.querySelectorAll<HTMLStyleElement>('style[data-mono-style-order]')]
        .find(candidate => Number(candidate.dataset.monoStyleOrder) > order);
      document.head.insertBefore(element, next ?? null);
      return element;
    });
    return () => { for (const element of elements) element.remove(); };
  });
}
