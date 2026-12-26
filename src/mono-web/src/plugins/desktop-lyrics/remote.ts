import { connectLanguage } from '../../../contracts/src/language-client';
import { translations, translationLocale } from '../ui-language/translations';
import * as connection from '../connection';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import * as remoteClient from '../remote-client/service';
import type { RemoteContext } from '../remote-client/service';
import { lyricsDocument } from '../../../contracts/src/lyrics';
import type { LyricLine } from '../../types/music';
import * as windowContract from '../../../../mono-desktop/src/plugins/window/remote.json';
import * as contract from '../../../../mono-host/contracts/src/desktop-remote.json';
import * as queueContract from '../../../../mono-host/contracts/src/playback-queue-remote.json';
import { createDesktopLyricsPlugin } from './index';
import { createPlaybackClock } from '../playback/clock';
import { createPlaybackEvents } from '../playback/events';
import type { CorePlayback, PlaybackBarSnapshot } from '../../../contracts/src/playback';
import { createDesktopPlaybackContent } from './services/playbackContent';

export function createRemoteDesktopLyricsPlugin(): Plugin<void> {
  return {
    name: 'mono.desktop-lyrics',
    async apply(ctx: Context) {
      // These local infrastructure children belong to this window's activation.
      await ctx.plugin(connection);
      await ctx.plugin(remoteClient);
      let languageReleases: (() => void)[] = [];
      const language = await connectLanguage((ctx as RemoteContext).remote, snapshot => {
        for (const release of languageReleases) release();
        languageReleases = snapshot.packs.map(pack => translations.register(pack));
        translationLocale.value = snapshot.locale;
      });
      ctx.effect(() => () => { for (const release of languageReleases) release(); return language.close(); });
      void language.done.catch(error => console.warn('Desktop lyrics language subscription failed', error));
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['parseLyrics'], events: ['lyricsChanged'] });
      const nativeWindow = await (ctx as RemoteContext).remote.$mount({ namespace: windowContract.serviceId, methods: ['resize','closeWindow'] });
      const playback = await (ctx as RemoteContext).remote.$mount({
        namespace: 'mono.playback-host-service', methods: ['readState', 'readPlaybackBar', 'togglePlayback', 'seek'], events: ['state', 'advanced', 'ended', 'coverChanged'],
      });
      const queue = await (ctx as RemoteContext).remote.$mount({
        namespace: queueContract.serviceId, methods: ['next', 'previous'],
      });
      const events = createPlaybackEvents({
        async on(topic, listener) {
          if (topic !== 'state' && topic !== 'advanced' && topic !== 'ended' && topic !== 'lyricsChanged' && topic !== 'coverChanged') {
            throw new Error('Unsupported desktop playback event');
          }
          let active = true;
          const subscription = topic === 'lyricsChanged'
            ? await remote.$subscribe(topic, data => listener(data as never))
            : await playback.$subscribe(topic, data => listener(data as never));
          void subscription.done.catch(error => { if (active) console.warn('Desktop playback subscription failed', error); });
          return () => { active = false; void subscription.close().catch(console.warn); };
        },
      });
      ctx.effect(() => () => events.dispose());
      const backend: Pick<CorePlayback, 'on' | 'readState'> = { on: events.on, readState: () => playback.readState({}) };
      const clock = createPlaybackClock(backend);
      ctx.effect(() => () => clock.dispose());
      await clock.initialize();
      const content = createDesktopPlaybackContent();
      const stopAdvanced = await backend.on('advanced', content.receiveCurrent);
      ctx.effect(() => stopAdvanced);
      const stopCover = await backend.on('coverChanged', content.receiveCover);
      ctx.effect(() => stopCover);
      let lyricsRevision = 0;
      const stopLyrics = await backend.on('lyricsChanged', update => {
        lyricsRevision++;
        content.receiveLyrics(update);
      });
      ctx.effect(() => stopLyrics);
      const trackRevision = content.getRevision();
      const clockRevision = clock.getRevision();
      const initialLyricsRevision = lyricsRevision;
      const snapshot = await playback.readPlaybackBar<PlaybackBarSnapshot>({});
      if (trackRevision === content.getRevision()) {
        content.receiveCurrent(snapshot.current);
        if (initialLyricsRevision === lyricsRevision && snapshot.selectedLyrics) content.receiveLyrics(snapshot.selectedLyrics);
      }
      if (clockRevision === clock.getRevision()) clock.restore(snapshot);
      ctx.provide('mono.desktop-lyrics.clock', clock.controller);
      ctx.provide('mono.desktop-lyrics.content', content);
      await ctx.plugin(createDesktopLyricsPlugin(async input => lyricsDocument(await remote.parseLyrics<LyricLine[]>(input)),
        { async resize(size) { await nativeWindow.resize(size); } },
        { async send(action) {
          if (action === 'toggle-play') await playback.togglePlayback({}, { timeoutMs: 30000 });
          else if (action === 'next' || action === 'previous') await queue[action]({}, { timeoutMs: 30000 });
          else await playback.seek({ seconds: action.time });
        } },
      ));
    },
  };
}
