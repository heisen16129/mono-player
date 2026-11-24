export interface TrayState {
  title: string;
  artist: string;
  isPlaying: boolean;
  menuItems: { pluginId: string; action: string; label: string; order: number }[];
}
export interface TrayMenuService {
  state(): Promise<TrayState>;
  action(action: string, pluginId?: string): Promise<void>;
  subscribe(listener: () => void | Promise<void>): Promise<() => Promise<void>>;
}
