import { inject, shallowRef } from 'vue';
import { NOTIFICATIONS_SERVICE } from '../plugin-host/ui/context';
import { useOnlineToast } from './useOnlineToast';

/** Uses the current optional plugin; no private message state or fallback UI. */
export function useNotifications() {
  const service = inject(NOTIFICATIONS_SERVICE, shallowRef());
  const { showOnlineToast } = useOnlineToast(service);
  return { notify: showOnlineToast };
}
