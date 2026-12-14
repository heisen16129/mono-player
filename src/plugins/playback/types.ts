import type { PlaybackClockController } from './clock';
import type { CurrentPlaybackController } from './current';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';

import type { SubscribeSpectrum } from '../../../packages/plugin-contracts/src/audio-spectrum';

export interface PlaybackService extends CorePlayback {
  subscribeSpectrum: SubscribeSpectrum;
  initializeStartup(): Promise<void>;
  readonly clock: PlaybackClockController;
  readonly current: CurrentPlaybackController;
  reportError(error: unknown): void;
}
