import { translations, translationLocale } from './translations';
import messages from './ui-messages.json';

export function uiText(key: keyof typeof messages, values: Record<string, string | number> = {}) {
  const fallback = translationLocale.value === 'zh-CN' ? key : messages[key];
  return translations.scope('mono.ui').t(key, fallback)
    .replace(/\{(\w+)\}/g, (token, name: string) => values[name] === undefined ? token : String(values[name]));
}
