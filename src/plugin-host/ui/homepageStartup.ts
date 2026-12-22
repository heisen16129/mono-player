import type { Context } from '@deepseek-ai/cordis';
import type { HostPackage } from '../package-management/packages';
import type { ReplacementChoice } from '../../plugins/content/replacementChoices';

export type HomepageChoice = Exclude<ReplacementChoice, 'mono'>;

type Reconcile = (packages: HostPackage[]) => void;
const resolvers = new WeakMap<Context, Reconcile>();

/** The native content coordinator, scoped to one application session. */
export function bindStartupHomepage(ctx: Context, reconcile: Reconcile) {
  const root = ctx.root;
  resolvers.set(root, reconcile);
  return () => { if (resolvers.get(root) === reconcile) resolvers.delete(root); };
}

export function reconcileStartupHomepage(ctx: Context, packages: HostPackage[]) {
  resolvers.get(ctx.root)?.(packages);
}

/** Keep the normal shell usable if an enabled homepage is unavailable or takes too long. */
export async function waitForStartupHomepage(choice: ReplacementChoice | undefined,
  prepare: (selected: HomepageChoice, signal: AbortSignal) => Promise<void>,
  timeoutMs = 2500) {
  if (!choice || choice === 'mono') return;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      prepare(choice, controller.signal),
      new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
