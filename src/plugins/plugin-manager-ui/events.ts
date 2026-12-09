import type {} from '@deepseek-ai/cordis';
declare module '@deepseek-ai/cordis/lib/types/events' { interface Events {
  'mono/plugins/runtime-changed': () => void;
  'mono/plugins/catalog-changed': () => void;
} }
export {};
