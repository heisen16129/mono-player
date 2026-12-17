import { watch } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { NotificationsService } from '../../../packages/plugin-contracts/src/notifications';

export function listenForPlayerErrors(service: NotificationsService) {
  const player = usePlayerStore();
  return watch(() => player.error, message => {
    if (!message) return;
    service.showNotification({ message, type: 'error' }); player.error = null;
  }, { immediate: true });
}
