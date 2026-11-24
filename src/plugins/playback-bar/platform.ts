import type { PlaybackBarClock } from './presentation';
import type { TimerService } from '../../../packages/plugin-contracts/src/timer';

export function createPlaybackBarClock(timer: TimerService): PlaybackBarClock {
  return { schedule: (callback, delay) => timer.timeout(callback, delay) };
}
