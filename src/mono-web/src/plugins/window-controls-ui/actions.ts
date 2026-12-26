import type { Context } from '@deepseek-ai/cordis';

const SERVICE = 'mono.window-desktop-service';

export function createMainWindowActions(ctx: Context) {
  const gateway = ctx['mono.remote-client'];
  return {
    isMaximized: () => gateway.call<boolean>(SERVICE, 'mainWindowIsMaximized', {}),
    minimize: () => gateway.call<void>(SERVICE, 'minimizeMainWindow', {}),
    toggleMaximize: () => gateway.call<void>(SERVICE, 'toggleMainWindowMaximize', {}),
    close: () => gateway.call<void>(SERVICE, 'closeMainWindow', {}),
  };
}

export type MainWindowActions = ReturnType<typeof createMainWindowActions>;
