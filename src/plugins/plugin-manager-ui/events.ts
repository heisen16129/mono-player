import type {} from '@deepseek-ai/cordis';
import type { OpenPackageRequest } from './services/preview';
declare module '@deepseek-ai/cordis/lib/types/events' { interface Events {
  'mono/plugins/runtime-changed': () => void;
  'mono/plugins/catalog-changed': () => void;
  'mono/plugins/open-package-requested': (request: OpenPackageRequest) => void;
} }
export {};
