import type { PlaybackClockController } from './clock';
import type { CurrentPlaybackController } from './current';
import type { CorePlayback, PlaybackQueueSnapshot } from '../../../packages/plugin-contracts/src/playback';

import type { SubscribeSpectrum } from '../../../packages/plugin-contracts/src/audio-spectrum';

export interface PlaybackService extends CorePlayback {
  subscribeSpectrum: SubscribeSpectrum;
  initializeStartup(): Promise<void>;
  receiveQueueSnapshot(snapshot: PlaybackQueueSnapshot): void;
  readonly clock: PlaybackClockController;
  readonly current: CurrentPlaybackController;
  reportError(error: unknown): void;
}
