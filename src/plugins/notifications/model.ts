import type { NotificationsService, NotificationSnapshot } from '../../../packages/plugin-contracts/src/notifications';

export interface NotificationClock {
  schedule(callback: () => void, delay: number): () => void;
}

export function createNotificationsService(clock: NotificationClock): NotificationsService & { dispose(): void } {
  let snapshot: NotificationSnapshot = Object.freeze({ message: null, variant: 'error' });
  let active = true, revision = 0;
  let cancel: (() => void) | undefined;
  const listeners = new Set<() => void>();
  function publish(message: string | null, variant = snapshot.variant) {
    if (snapshot.message === message && snapshot.variant === variant) return;
    snapshot = Object.freeze({ message, variant });
    for (const listener of [...listeners]) listener();
  }
  function clearTimer() { revision++; cancel?.(); cancel = undefined; }
  function assertActive() { if (!active) throw new Error('Notifications service has stopped'); }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    show(message, variant = 'error') {
      assertActive(); clearTimer();
      const generation = revision;
      cancel = clock.schedule(() => {
        if (!active || generation !== revision) return;
        cancel = undefined; publish(null);
      }, 3600);
      publish(message, variant);
    },
    close() { assertActive(); clearTimer(); publish(null); },
    dispose() {
      if (!active) return;
      active = false; clearTimer(); listeners.clear();
      snapshot = Object.freeze({ message: null, variant: 'error' });
    },
  };
}
