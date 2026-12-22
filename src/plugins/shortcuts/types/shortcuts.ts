

export interface ServiceShortcut {
  id: string;
  shortcut: string;
  trigger?: 'keyboard' | 'double' | 'hold' | 'mouse';
  panelKey?: string | null;
  enabled?: boolean;
  global?: boolean;
  repeatWhileHeld?: boolean;
  pluginId?: string;
  actionId?: string;
  serviceId: string;
  method: string;
  params: unknown;
}
