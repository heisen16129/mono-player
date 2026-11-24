import { connectLanguage } from '../../../packages/plugin-contracts/src/language-client';
import { translations, translationLocale } from '../ui-language/translations';
import * as connection from '../connection';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import * as gateway from '../gateway-desktop/service';
import * as remoteClient from '../remote-client/service';
import type { RemoteContext } from '../remote-client/service';
import { lyricsDocument } from '../../../packages/plugin-contracts/src/lyrics';
import type { LyricLine } from '../../types/music';
import type { DesktopPresentationSnapshot } from '../../../packages/plugin-contracts/src/desktop-presentation';
import * as contract from '../../../packages/plugin-contracts/src/desktop-remote.json';
import { createDesktopLyricsPlugin } from './index';

export function createRemoteDesktopLyricsPlugin(): Plugin<void> {
  return {
    name: 'mono.desktop-lyrics',
    async apply(ctx: Context) {
      // These local infrastructure children belong to this window's activation.
      await ctx.plugin(connection);
      await ctx.plugin(gateway);
      await ctx.plugin(remoteClient);
      let languageReleases: (() => void)[] = [];
      const language = await connectLanguage((ctx as RemoteContext).remote, snapshot => {
        for (const release of languageReleases) release();
        languageReleases = snapshot.packs.map(pack => translations.register(pack));
        translationLocale.value = snapshot.locale;
      });
      ctx.effect(() => () => { for (const release of languageReleases) release(); return language.close(); });
      void language.done.catch(error => console.warn('Desktop lyrics language subscription failed', error));
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['readPresentation','sendAction','resize','parseLyrics'] });
      await ctx.plugin(createDesktopLyricsPlugin(async input => lyricsDocument(await remote.parseLyrics<LyricLine[]>(input)),
        { async resize(size) { await remote.resize(size); } },
        { send: action => remote.sendAction({ action }) },
        { async read(afterVersion) { return JSON.parse(await remote.readPresentation<string>(afterVersion === undefined ? {} : { afterVersion })) as DesktopPresentationSnapshot | null; } },
      ));
    },
  };
}
