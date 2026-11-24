import { Context, Service } from '@deepseek-ai/cordis';
import type { TimerCallback, TimerDisposer, TimerService } from '../../../packages/plugin-contracts/src/timer';

export interface TimerClock {
  schedule(callback: () => void, delay: number, repeat: boolean): () => void;
  report(error: unknown): void;
}
const clock: TimerClock = {
  schedule(callback, delay, repeat) {
    const id = repeat ? globalThis.setInterval(callback, delay) : globalThis.setTimeout(callback, delay);
    return () => { if (repeat) globalThis.clearInterval(id); else globalThis.clearTimeout(id); };
  },
  report: error => console.error('Plugin timer callback failed', error),
};

class Timers extends Service implements TimerService {
  private state = { active: true, tasks: new Set<TimerDisposer>() };
  constructor(ctx: Context, private clock: TimerClock) {
    super(ctx, 'mono.timer');
    ctx.effect(() => async () => {
      this.state.active = false;
      await Promise.all([...this.state.tasks].map(stop => stop()));
    });
  }
  private schedule(callback: TimerCallback, delay: number, repeat: boolean, cancelled?: () => void): TimerDisposer {
    if (!this.state.active) throw new Error('Timer service has stopped');
    if (typeof callback !== 'function' || !Number.isFinite(delay) || delay < (repeat ? 1 : 0) || delay > 2147483647) throw new RangeError('Invalid timer callback or delay');
    let active = true;
    let release!: TimerDisposer;
    release = this.ctx.effect(() => {
      const cancel = this.clock.schedule(() => {
        if (!active || !this.state.active) return;
        try { void Promise.resolve(callback()).catch(error => this.clock.report(error)); }
        catch (error) { this.clock.report(error); }
        finally { if (!repeat) void release(); }
      }, delay, repeat);
      return () => {
        active = false; cancel(); this.state.tasks.delete(release); cancelled?.();
      };
    }, repeat ? 'mono.timer.interval' : 'mono.timer.timeout');
    this.state.tasks.add(release);
    return release;
  }
  timeout(callback: TimerCallback, delay: number): TimerDisposer;
  timeout(delay: number): Promise<void>;
  timeout(callback: TimerCallback | number, delay?: number): TimerDisposer | Promise<void> {
    if (typeof callback !== 'number') return this.schedule(callback, delay!, false);
    let settled = false;
    const promise = new Promise<void>((resolve, reject) => {
      this.schedule(() => { settled = true; resolve(); }, callback, false, () => {
        if (!settled) { settled = true; reject(new DOMException('Timer owner has stopped', 'AbortError')); }
      });
    });
    // Ownership cancellation must not create an unhandled rejection if abandoned.
    void promise.catch(() => {});
    return promise;
  }
  interval(callback: TimerCallback, delay: number): TimerDisposer { return this.schedule(callback, delay, true); }
}

export function createTimerPlugin(timerClock: TimerClock = clock) {
  return { name: 'mono.timer', apply(ctx: Context) {
    new Timers(ctx, timerClock);
    ctx.mixin('mono.timer', ['timeout', 'interval']);
  } };
}
export const { name, apply } = createTimerPlugin();

declare module '@deepseek-ai/cordis' {
  interface Context {
    'mono.timer': TimerService;
    timeout: TimerService['timeout'];
    interval: TimerService['interval'];
  }
}
