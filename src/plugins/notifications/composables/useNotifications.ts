import { inject, shallowRef, onScopeDispose, type ShallowRef } from 'vue';
import { NOTIFICATIONS_SERVICE } from '../../../plugin-host/ui/context';
import type { NotificationsService, NotificationVariant } from '../../../../packages/plugin-contracts/src/notifications';

export function useNotifications(provider?: ShallowRef<NotificationsService | undefined>) {
  const service = provider ?? inject(NOTIFICATIONS_SERVICE, shallowRef());
  let active = true;
  onScopeDispose(() => { active = false; });
  return { notify(message: string, variant: NotificationVariant = 'error') {
    if (active) service.value?.showNotification({ message, type: variant });
  } };
}
