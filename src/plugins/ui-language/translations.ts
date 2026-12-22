import { shallowRef } from 'vue';
export interface LanguagePack { locale: string; name: string; messages: Record<string, Record<string, string>> }
export function createTranslations(current: () => string) {
  const packs = shallowRef<LanguagePack[]>([]);
  function register(pack: LanguagePack) {
    if (!pack.locale || pack.locale === 'system' || !pack.name) throw Error('Invalid language pack');
    const canonical = Intl.getCanonicalLocales(pack.locale)[0];
    if (canonical !== pack.locale) throw Error('Language pack locale must be canonical');
    for (const existing of packs.value.filter(item => item.locale === pack.locale)) {
      for (const [namespace, entries] of Object.entries(pack.messages)) {
        if (Object.keys(entries).some(key => key in (existing.messages[namespace] ?? {}))) throw Error('Duplicate translation key');
      }
    }
    const snapshot = structuredClone(pack);
    packs.value = [...packs.value, snapshot];
    return () => { packs.value = packs.value.filter(item => item !== snapshot); };
  }
  return {
    packs,
    resolve(locale: string) { return locale === 'zh-CN' || locale === 'en-US' || packs.value.some(pack => pack.locale === locale) ? locale : 'en-US'; },
    register,
    scope(namespace: string) { return { t(key: string, fallback = key) {
      for (const pack of packs.value) {
        if (pack.locale === current()) {
          const value = pack.messages[namespace]?.[key];
          if (value !== undefined) return value;
        }
      }
      return fallback;
    } }; },
    dispose() { packs.value = []; },
  };
}
export const translationLocale = shallowRef('en-US');
export const translations = createTranslations(() => translationLocale.value);

export function availableLanguages() {
  return [...new Map([
    { locale: 'zh-CN', name: '简体中文' },
    { locale: 'en-US', name: 'English' },
    ...translations.packs.value,
  ].map(pack => [pack.locale, pack])).values()];
}
