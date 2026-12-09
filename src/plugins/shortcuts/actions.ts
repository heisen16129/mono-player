import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { usePlayerStore } from '../../stores/player';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';
import type { InAppShortcutActions } from './runtime';
import { closeDesktopLyrics, isDesktopLyricsVisible, openSelectedDesktopLyrics } from '../desktop-lyrics/services/desktopLyricsOptions';
export function shortcutActions(player: ReturnType<typeof usePlayerStore>, queue: () => PlaybackQueueService | undefined): InAppShortcutActions {
  let lastPrevious=0;
  const run=(operation:()=>void|Promise<unknown>)=>{Promise.resolve().then(operation).catch(error=>{player.error=error instanceof Error?error.message:String(error);});};
  const volume=(delta:number)=>run(async()=>{
    const playback=player.requirePlayback(), state=await playback.readState();
    const value=Math.max(0,Math.min(1,state.volume+delta));
    await playback.setMuted(value===0);await playback.setVolume(value);
  });
  return {
    nextTrack:()=>run(()=>queue()?.next()),
    previousTrack:()=>{const now=performance.now();if(now-lastPrevious<120)return;lastPrevious=now;run(()=>queue()?.previous());},
    togglePlayback:()=>run(async()=>{if(!player.currentTrack)return;const playback=player.requirePlayback();if(await playback.isPlaying())await playback.pause(readSetting('fadePlayback'));else await playback.resume();}),
    toggleDesktopLyrics:()=>run(async()=>{const playback=player.requirePlayback();if(await isDesktopLyricsVisible(playback))await closeDesktopLyrics(playback);else await openSelectedDesktopLyrics(playback);}),
    toggleFavorite:()=>run(()=>player.toggleFavorite(player.currentTrack)),
    togglePlaybackMode:()=>run(() => queue()?.mode.toggle()),
    volumeDown:()=>volume(-0.05),volumeUp:()=>volume(0.05),
  };
}
