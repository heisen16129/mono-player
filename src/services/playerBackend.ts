export type {PlaybackQueueSnapshot as RustQueueSnapshot} from '../../packages/plugin-contracts/src/playback';

export type {PlaybackState as RustPlayerState,PlaybackAudioFrame as RustAudioFrame,PlaybackAdvanced as RustPlaybackAdvancedEvent,PlaybackCoverChanged as RustCoverChangedEvent,PlaybackOutputDeviceFallback as RustOutputDeviceFallbackEvent} from '../../packages/plugin-contracts/src/playback-events';
export type {AudioOutputDevice as RustAudioOutputDevice} from '../../packages/plugin-contracts/src/playback';
export function isRustPlayableUrl(source: string): boolean {
  return source.startsWith('http://') || source.startsWith('https://');
}
