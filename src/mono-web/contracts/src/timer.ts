export type TimerCallback = () => void | Promise<void>;
export type TimerDisposer = () => void | Promise<void>;

export interface TimerService {
  timeout(callback: TimerCallback, delay: number): TimerDisposer;
  /** Rejects with AbortError if its owning plugin or timer provider stops. */
  timeout(delay: number): Promise<void>;
  interval(callback: TimerCallback, delay: number): TimerDisposer;
}
