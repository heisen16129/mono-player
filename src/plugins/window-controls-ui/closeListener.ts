import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-layout';
import { windowCloseEvents } from './nativeClose';
import { requestWindowClose } from './close';

export function registerWindowCloseListener(ctx: Context) {
  ctx.inject(['mono.layout'], child => {
    const layout = child['mono.layout'];
    child.effect(() => windowCloseEvents.register({ priority: 0,
      enabled: () => child.get('mono.layout') === layout,
      handle(event) { event.preventDefault(); return requestWindowClose(layout, readSetting('closeAction')); },
    }));
  });
}
