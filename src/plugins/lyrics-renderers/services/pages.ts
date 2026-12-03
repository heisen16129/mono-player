import { hostClient } from '../../../platform/host';

export const startLyricsSettings = (pluginId: string) => hostClient.startPage(pluginId, 'settings');
export const startLyricsPreview = (pluginId: string) => hostClient.startPage(pluginId, 'preview');
