import { translations } from './translations';
import { ref } from 'vue';
import type { AppLocale, Locale } from './types/locale';
export const preferredLocale = ref<Locale>('system');
function browserLanguage(){return typeof navigator==='undefined'?'':navigator.language||navigator.languages?.[0]||'';}
const language=ref(browserLanguage());
export function refreshSystemLanguage(){language.value=browserLanguage();}
export function systemLocale():AppLocale{const locale=language.value; if(locale.toLowerCase().startsWith('zh'))return 'zh-CN'; const match=translations.packs.value.find(pack=>pack.locale.toLowerCase()===locale.toLowerCase()||pack.locale.split('-')[0].toLowerCase()===locale.split('-')[0].toLowerCase());return match?.locale??'en-US';}
