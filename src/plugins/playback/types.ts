import type { PlaybackClockController } from './clock';
import type { CurrentPlaybackController } from './current';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { PlaybackModeController } from './mode';

export interface PlaybackService extends CorePlayback {
  initializeStartup(): Promise<void>;
  readonly clock: PlaybackClockController;
  readonly current: CurrentPlaybackController;
  reportError(error: unknown): void;
  readonly mode: PlaybackModeController;
}
