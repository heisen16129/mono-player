import type { PlayerSettings } from '../../../types/music';



export const trackTableDefaults = {
  showTrackCovers: true,
  trackListCoverSource: 'thumbnail',
} satisfies Partial<PlayerSettings>;
