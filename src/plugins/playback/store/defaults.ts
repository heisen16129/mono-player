import type { PlayerSettings } from '../../../types/music';



export const playbackDefaults = {
audioCacheDir: '',
audioCacheMaxMb: 1024,
qualityFallback: 'lower',
onlinePlaybackFailureAction: 'pause',
seamlessPlayback: true,
fadePlayback: false,
crossfadePlayback: false
} satisfies Partial<PlayerSettings>;
