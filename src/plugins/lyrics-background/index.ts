import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import Background from './components/LyricsHostBackground.vue';
import { lyricsHostBackgroundSlot } from './outlet';

export const name = 'mono.lyrics-background';
export const inject = clientInject(monoClientPackage);

export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared(lyricsHostBackgroundSlot, slot =>
    slot.register({ kind: 'single', component: Background })));
}
