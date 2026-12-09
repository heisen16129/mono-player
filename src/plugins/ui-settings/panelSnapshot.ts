import type { Context } from '@deepseek-ai/cordis';
import { ref, shallowRef } from 'vue';
import { getErrorMessage } from '../../utils/error';
import type {} from './index';

interface PanelSnapshotOptions<T> {
  id: string;
  load(): Promise<T>;
  subscribe(change: (value?: T) => void, disconnected: (error: unknown) => void): Promise<() => Promise<void>>;
}

export function createPanelSnapshot<T>(ctx: Context, tab: string, options: PanelSnapshotOptions<T>) {
  const value = shallowRef<T>();
  const loading = ref(false);
  const error = ref('');
  let active = true;
  let visible = false;
  let dirty = true;
  let revision = 0;
  let publication = 0;
  let writes = Promise.resolve();
  let pending: Promise<void> | undefined;
  let close: (() => Promise<void>) | undefined;
  let subscriptionRevision = 0;

  function publish(next: T) {
    revision++;
    publication++;
    dirty = false;
    value.value = next;
    error.value = '';
  }

  function invalidate() {
    revision++;
    dirty = true;
    if (visible) void read();
  }

  function read() {
    if (!active || !dirty) return Promise.resolve();
    if (pending) return pending;
    loading.value = true;
    error.value = '';
    pending = Promise.resolve().then(async () => {
      if (!active) { loading.value = false; pending = undefined; return; }
      try {
        if (!close) {
          const connection = ++subscriptionRevision;
          const unsubscribe = await options.subscribe(next => {
            if (!active || connection !== subscriptionRevision) return;
            if (next === undefined) invalidate();
            else publish(next);
          }, cause => {
            if (!active || connection !== subscriptionRevision) return;
            subscriptionRevision++;
            close = undefined;
            revision++;
            dirty = true;
            error.value = getErrorMessage(cause);
          });
          if (!active || connection !== subscriptionRevision) {
            await unsubscribe();
            return;
          }
          close = unsubscribe;
        }
        do {
          if (!active || !dirty) return;
          const request = revision;
          const previousPublication = publication;
          const result = await options.load();
          if (!active || previousPublication !== publication) continue;
          if (request === revision) publish(result);
          else if (value.value === undefined) value.value = result;
        } while (active && visible && dirty);
      } catch (cause) {
        if (active) error.value = getErrorMessage(cause);
      } finally {
        loading.value = false;
        pending = undefined;
      }
    });
    return pending;
  }

  ctx.inject(['mono.ui-settings'], child => {
    child.effect(() => child['mono.ui-settings'].registerPanelReader(tab, {
      id: options.id,
      snapshot: () => value.value,
      read,
      setVisible(next) { visible = next; },
    }));
  });
  ctx.effect(() => () => {
    active = false;
    visible = false;
    void close?.().catch(console.warn);
  });

  function write(operation: () => Promise<T>) {
    const saving = writes.then(async () => {
      if (!active) return;
      const request = revision;
      const result = await operation();
      if (active && request === revision) publish(result);
    });
    writes = saving.catch(() => {});
    return saving;
  }

  return { value, loading, error, write, invalidate };
}

export type PanelSnapshot<T> = ReturnType<typeof createPanelSnapshot<T>>;
