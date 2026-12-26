import type { Context } from '@deepseek-ai/cordis';
import { windowCloseEvents } from './nativeClose';
import type { MainWindowActions } from './actions';

export function registerWindowCloseListener(ctx: Context, actions: MainWindowActions) {
  ctx.effect(() => windowCloseEvents.register({
    priority: 0,
    enabled: () => true,
    handle(event) { event.preventDefault(); return actions.close(); },
  }));
}
