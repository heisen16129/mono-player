import type { NotificationsService, ShowNotification } from '../../../packages/plugin-contracts/src/notifications';
import { registerFrontendPageService } from '../../plugin-host/pages/frontendServices';

const scope = 'notifications.show';
const MAX_LENGTH = 400;
const MAX_PER_WINDOW = 3;
const WINDOW_MS = 10_000;

export function exposeNotificationMethod(notifications: NotificationsService, now = () => performance.now()) {
  const recent = new Map<string, { at: number; signature: string }[]>();
  return registerFrontendPageService({
    serviceId: 'mono.notifications', version: '1.0.0',
    methods: {
      showNotification: {
        input: { type: 'object', additionalProperties: false, required: ['message', 'type'],
          properties: { message: { type: 'string', maxLength: MAX_LENGTH },
            type: { enum: ['success', 'info', 'error'] } } },
        output: { type: 'null' },
        permissions: [scope],
        invoke(value, caller) {
          if (!value || typeof value !== 'object' || Array.isArray(value) ||
              Object.keys(value).sort().join(',') !== 'message,type') throw { code: 'INVALID_ARGUMENT' };
          const { message, type } = value as ShowNotification;
          if (typeof message !== 'string' || !message.trim() || message.length > MAX_LENGTH ||
              !['success', 'info', 'error'].includes(type)) throw { code: 'INVALID_ARGUMENT' };
          const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
          const text = clean(message);
          if (!text) throw { code: 'INVALID_ARGUMENT' };
          const at = now();
          for (const [key, values] of recent) {
            if (at - values.at(-1)!.at >= WINDOW_MS) recent.delete(key);
          }
          const values = (recent.get(caller.pluginId) ?? []).filter(entry => at - entry.at < WINDOW_MS);
          const signature = type + ':' + text;
          if (values.length >= MAX_PER_WINDOW || values.some(entry => entry.signature === signature)) return null;
          if (!recent.has(caller.pluginId) && recent.size >= 128) return null;
          recent.set(caller.pluginId, [...values, { at, signature }]);
          const source = clean(caller.title).slice(0, 80) || caller.pluginId;
          notifications.showNotification({ message: '插件「' + source + '」：' + text, type });
          return null;
        },
      },
    },
  });
}
