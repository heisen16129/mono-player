import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPrioritySettings } from './priority';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/local-lyrics-remote.json';
import { createLocalLyricsPlugin } from './index';

export function createRemoteLocalLyricsPlugin(): Plugin<void> {
  return {
    name: 'mono.local-lyrics-ui',
    inject: clientInject(monoClientPackage),
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: Object.keys(contract.methods) });
      await registerPrioritySettings(ctx);
      await ctx.plugin(createLocalLyricsPlugin(track => remote.resolve({ track: { path: track.path, title: track.title, artist: track.artist } })));
    },
  };
}
