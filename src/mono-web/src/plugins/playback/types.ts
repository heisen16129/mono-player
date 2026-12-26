import type { PlaybackClockController } from './clock';
import type { CurrentPlaybackController } from './current';
import type { CorePlayback, PlaybackQueueSnapshot } from '../../../contracts/src/playback';

import type { SubscribeSpectrum } from '../../../contracts/src/audio-spectrum';

export interface PlaybackService extends CorePlayback {
  subscribeSpectrum: SubscribeSpectrum;
  initializeStartup(): Promise<void>;
  receiveQueueSnapshot(snapshot: PlaybackQueueSnapshot): void;
  readonly clock: PlaybackClockController;
  readonly current: CurrentPlaybackController;
  reportError(error: unknown): void;
}
