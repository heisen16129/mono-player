import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-layout';
import { usePlayerStore } from '../../stores/player';
import { windowCloseEvents } from './nativeClose';
import { requestWindowClose } from './close';

export function registerWindowCloseListener(ctx: Context) {
  ctx.inject(['mono.layout'], child => {
    const layout = child['mono.layout'], player = usePlayerStore();
    child.effect(() => windowCloseEvents.register({ priority: 0,
      enabled: () => child.get('mono.layout') === layout,
      handle(event) { event.preventDefault(); return requestWindowClose(layout, player.settings.closeAction); },
    }));
  });
}
