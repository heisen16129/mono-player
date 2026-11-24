import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-language';
import messages from './messages.json';
export const name = 'mono.ui-language-ja';
export const inject = ['mono.i18n'];
let currentMessages = messages;
const updates = new Set<() => void>();

export function apply(ctx: Context) {
  const i18n = ctx['mono.i18n'];
  let release = i18n.register({ locale: 'ja-JP', name: '日本語', messages: currentMessages });
  const refresh = () => {
    release();
    release = i18n.register({ locale: 'ja-JP', name: '日本語', messages: currentMessages });
  };
  ctx.effect(() => {
    updates.add(refresh);
    return () => { updates.delete(refresh); release(); };
  });
}

if (import.meta.hot) {
  import.meta.hot.accept('./messages.json', next => {
    if (!next) return;
    currentMessages = next.default;
    for (const refresh of updates) refresh();
  });
  import.meta.hot.dispose(() => updates.clear());
}
