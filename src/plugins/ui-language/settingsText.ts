import { translations, translationLocale } from './translations';
import messages from './settings-messages.json';
export function settingsText(key: string) {
  const entry = (messages as Record<string, Record<string, string>>)[key];
  return translations.scope('mono.settings-ui').t(key, entry?.[translationLocale.value] ?? entry?.['en-US'] ?? key);
}
