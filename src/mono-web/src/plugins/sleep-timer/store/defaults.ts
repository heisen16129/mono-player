import type { PlayerSettings } from '../../../types/music';



export const sleepTimerDefaults = {
sleepTimerAction: 'stop',
sleepTimerMinutes: 30
} satisfies Partial<PlayerSettings>;
