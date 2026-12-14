import type { HostRequest } from '../../../packages/plugin-contracts/src';
import { pageThemeColors, validatePageTheme } from '../../../packages/plugin-contracts/src/page-theme';

export function bindPageTheme(frame: HTMLIFrameElement, dispatch: (request: HostRequest) => Promise<unknown>) {
  const doc = frame.ownerDocument;
  const appearance = matchMedia('(prefers-color-scheme: dark)');
  const capture = () => {
    const style = getComputedStyle(frame);
    const value = style.colorScheme.trim();
    const colorScheme = value === 'dark' || value === 'light' ? value
      : value.includes('dark') && appearance.matches ? 'dark'
      : value.includes('light') ? 'light' : 'normal';
    return validatePageTheme({
      colorScheme,
      colors: Object.fromEntries(pageThemeColors.map(key => [key, style.getPropertyValue(key).trim()])),
    }, V => CSS.supports('color', V)) ?? null;
  };

  return {
    async dispatch(request: HostRequest) {
      if (request.method === 'page.theme.snapshot') {
        if (!request.params || typeof request.params !== 'object' || Array.isArray(request.params) || Object.keys(request.params).length)
          throw { code: 'INVALID_ARGUMENT' };
        return capture();
      }
      const result = await dispatch(request);
      if (request.method === 'host.describe' && result && typeof result === 'object' && 'methods' in result && Array.isArray(result.methods))
        return { ...result, methods: [...new Set([...result.methods, 'page.theme.snapshot'])] };
      return result;
    },
    watchTheme(changed: () => void) {
      // Observe the active CSS scope only while a verified page is subscribed.
      const observer = new MutationObserver(changed);
      for (let element = frame.parentElement; element; element = element.parentElement)
        observer.observe(element, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
      observer.observe(doc.head, { childList: true, characterData: true, subtree: true });
      appearance.addEventListener('change', changed);
      return () => { observer.disconnect(); appearance.removeEventListener('change', changed); };
    },
  };
}
