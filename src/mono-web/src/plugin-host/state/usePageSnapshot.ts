import { onScopeDispose, shallowRef } from 'vue';
import { getErrorMessage } from '../../utils/error';

export function usePageSnapshot<T>(read: () => Promise<T>, subscribe: (changed: () => void) => Promise<() => void>) {
  const data = shallowRef<T>();
  const error = shallowRef<string>();
  let active = true;
  let request = 0;
  let close: (() => void) | undefined;
  async function refresh() {
    const current = ++request;
    try {
      const result = await read();
      if (active && current === request) { data.value = result; error.value = undefined; }
    } catch (cause) {
      if (active && current === request) error.value = getErrorMessage(cause);
    }
  }
  onScopeDispose(() => { active = false; close?.(); });
  void subscribe(() => { if (active) void refresh(); }).then(stop => {
    if (active) { close = stop; void refresh(); }
    else stop();
  }, () => { if (active) void refresh(); });
  return { data, error, refresh };
}
