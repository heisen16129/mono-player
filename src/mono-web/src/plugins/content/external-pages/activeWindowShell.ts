import type { InjectionKey } from 'vue';
import type { HostPackage } from '../../../plugin-host/package-management/packages';

export interface ActiveWindowShell {
  readonly pluginId: string;
  readonly revision: string;
  close(): Promise<void>;
  reopen(): void;
}

export const activeWindowShellKey: InjectionKey<ActiveWindowShell> = Symbol('mono.active-window-shell');

export function ownsWindowShell(item: HostPackage, shell: ActiveWindowShell | undefined): shell is ActiveWindowShell {
  return !!shell && shell.pluginId === item.manifest.id && shell.revision === item.revision;
}

/** The backend must see the isolated page stopped before it will revoke the package. */
export async function disableWithWindowShell(item: HostPackage, shell: ActiveWindowShell | undefined, disable: () => Promise<void>) {
  if (!ownsWindowShell(item, shell)) return disable();
  try {
    await shell.close();
    await disable();
  } catch (error) {
    shell.reopen();
    throw error;
  }
}

/** Bound the UI wait without pretending that a native plugin instance has stopped. */
export function waitForPreviewClose(closing: Promise<void>, timeoutMs = 5000): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    closing,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Mono 关闭插件预览超时，可以返回插件列表。')), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
