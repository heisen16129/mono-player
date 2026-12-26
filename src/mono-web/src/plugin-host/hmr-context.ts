import type { Context } from '@deepseek-ai/cordis';
export interface HmrHost {
  initial?: unknown;
  read(): Promise<unknown>;

  reload(reason: 'configuration' | 'code'): void | Promise<void | { applied: true; snapshot: unknown }>;
  subscribeCode?(listener: () => void): () => void;
}
const key = Symbol('mono.hmr.host');
export const bindHmrHost = (context: Context, host: HmrHost): Context => context.extend({ [key]: host });
export function hmrHost(context: Context): HmrHost {
  const host = (context as unknown as Record<symbol, HmrHost>)[key];
  if (!host) throw new Error('HMR host is unavailable');
  return host;
}
