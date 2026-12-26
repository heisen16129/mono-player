import type { NotificationClock } from './model';
import type { TimerService } from '../../../contracts/src/timer';

export function createNotificationClock(timer: TimerService): NotificationClock {
  return { schedule: (callback, delay) => timer.timeout(callback, delay) };
}
