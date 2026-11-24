import { onScopeDispose, type ShallowRef } from 'vue';
import type { NotificationsService, NotificationVariant } from '../../packages/plugin-contracts/src/notifications';

export type OnlineToastVariant = NotificationVariant;

/** Compatibility action name; state and timers belong to the optional plugin. */
export function useOnlineToast(service: ShallowRef<NotificationsService | undefined>) {
  let active = true;
  onScopeDispose(() => { active = false; });
  return {
    showOnlineToast(message: string, variant: OnlineToastVariant = 'error') {
      if (active) service.value?.show(message, variant);
    },
  };
}
