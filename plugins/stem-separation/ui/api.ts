import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { applyHostTheme } from './utils/hostTheme';
import type { StemBatchStatus, StemEnvironmentStatus, StemSeparationStatus } from './types/stemSeparation';
const host = connectPageHost();
void host.then(async client => {
  const theme = await client.subscribe('page.theme.changed', applyHostTheme);
  applyHostTheme(theme.initial);
}).catch(() => { /* Older hosts keep the plugin's own readable theme. */ });
const control = host.then(client => client.remote.$mount({ namespace: 'org.mono.stem-separation.control', methods: ['getEnvironment', 'checkEnvironment', 'prepareEnvironment', 'cancelEnvironment', 'getTask', 'getBatch', 'startBatch', 'cancelBatch', 'getOutputDirectory'] }));
const files = host.then(client => client.remote.$mount({ namespace: 'mono.file-operations-host-service', methods: ['beginSelection', 'readSelection', 'cancelSelection', 'releaseEntry', 'revealFile'] }));
void control.catch(() => {}); void files.catch(() => {});
async function call<T>(method: string, params: unknown = {}): Promise<T> {
  return JSON.parse(await (await control)[method]<string>(params));
}
let active = true;
window.addEventListener('pagehide', () => { active = false; void host.then(client => client.close()); }, { once: true });
async function chooseInput(kind: 'file' | 'directory') {
  const api = await files;
  const { selectionId } = await api.beginSelection<{selectionId: string}>({ kind: kind === 'file' ? 'files' : 'folders', multiple: false });
  let completed = false;
  try {
    while (active) {
      const result = await api.readSelection<{done: boolean; entries: {id: string; name: string; path: string}[] | null}>({ selectionId });
      if (result.done) {
        completed = true;
        const entry = result.entries?.[0];
        if (!entry) return null;
        await api.releaseEntry({ id: entry.id });
        return { name: entry.name, reference: entry.path };
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return null;
  } finally { if (!completed) await api.cancelSelection({ selectionId }).catch(() => {}); }
}
export const separation = {
  chooseInput,
  revealOutput: async (path: string) => (await files).revealFile({ path }),
  getEnvironment: () => call<StemEnvironmentStatus>('getEnvironment'),
  checkEnvironment: () => call<StemEnvironmentStatus>('checkEnvironment'),
  prepareEnvironment: () => call<StemEnvironmentStatus>('prepareEnvironment'),
  cancelEnvironment: () => call<void>('cancelEnvironment'),
  getTask: () => call<StemSeparationStatus | null>('getTask'),
  getBatch: () => call<StemBatchStatus | null>('getBatch'),
  startBatch: (source: string) => call<StemBatchStatus>('startBatch', { source }),
  cancelBatch: () => call<void>('cancelBatch'),
  getOutputDirectory: () => call<string>('getOutputDirectory'),
};
