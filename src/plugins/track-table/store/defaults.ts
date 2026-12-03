import type { PlayerSettings } from '../../../types/music';



export const trackTableDefaults = {
showTrackNumbers: true,
showTrackCovers: true
} satisfies Partial<PlayerSettings>;
