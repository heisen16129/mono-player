export type SleepTimerAction = 'stop' | 'exit' | 'finishTrack';
export interface SleepTimerSnapshot {
  readonly action: SleepTimerAction;
  readonly endsAtMs: number | null;
  readonly isActive: boolean;
  readonly isPaused: boolean;
  readonly remainingSeconds: number;
  readonly totalSeconds: number;
}
export interface SleepTimerViewSnapshot {
  readonly timer: SleepTimerSnapshot;
  readonly hours: number;
  readonly minutes: number;
  readonly action: SleepTimerAction;
  readonly dialogOpen: boolean;
  readonly statusOpen: boolean;
  readonly busy: boolean;
}
export interface SleepTimerService {
  getSnapshot(): SleepTimerViewSnapshot;
  subscribe(listener: () => void): () => void;
  toggle(): void;
  closeDialog(): void;
  closeStatus(): void;
  setHours(hours: number): void;
  setMinutes(minutes: number): void;
  setPreset(minutes: number): void;
  setAction(action: SleepTimerAction): void;
  start(): Promise<void>;
  clear(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
}
