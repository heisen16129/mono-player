import type { StyleValue } from 'vue';

export interface TrackCoverEqualizerProps {
  loading?: boolean;
  playing?: boolean;
  trackId: number;
  trackTitle: string;
}

export type TrackCoverEqualizerBarStyle = StyleValue;
