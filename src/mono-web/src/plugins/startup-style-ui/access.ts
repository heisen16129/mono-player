import type { RemoteClient } from '../../../contracts/src/remote-client';

export type StartupStyle = { id: string; title: string; builtin: boolean; client?: boolean; previewUrl?: string };
export type StartupStyleSnapshot = { selectedId: string; defaultId: string; styles: StartupStyle[] };

export function createStartupStyleAccess(remote: () => RemoteClient) {
  const mount = () => remote().$mount({
    namespace: 'mono.ui-theme-host-service', methods: ['listStartupStyles', 'selectStartupStyle'],
  });
  let mounted: ReturnType<typeof mount> | undefined;
  function connect() {
    // Remote mounts belong to the plugin fiber, not the tab's Vue instance.
    // Share the pending mount as well, and let Retry recover failed mounts.
    return mounted ??= mount().catch(error => { mounted = undefined; throw error; });
  }
  return {
    async list() { return (await connect()).listStartupStyles<StartupStyleSnapshot>({}); },
    async select(id: string) { return (await connect()).selectStartupStyle<StartupStyleSnapshot>({ id }); },
  };
}

export type StartupStyleAccess = ReturnType<typeof createStartupStyleAccess>;
