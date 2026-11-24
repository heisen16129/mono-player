import { defineComponent, h, inject, onScopeDispose, provide, type Component, type InjectionKey } from 'vue';
import type { FileStorage } from '../../../packages/plugin-contracts/src/storage-files';
import type { FileSelectionOptions } from '../../../packages/plugin-contracts/src/file-operations';
import { selectMediaPreview } from './selection';

const FILES: InjectionKey<FileStorage> = Symbol('mono.storage-files.consumer');

export function withFileStorage(component: Component, files: FileStorage) {
  return defineComponent({
    inheritAttrs: false,
    setup(_, { attrs, slots }) {
      provide(FILES, files);
      return () => h(component, attrs, slots);
    },
  });
}

export function useFileSelection() {
  const files = inject(FILES, undefined);
  const controller = new AbortController();
  onScopeDispose(() => controller.abort());
  async function select(directory: boolean, options: Omit<FileSelectionOptions, 'signal'> = {}) {
    if (!files) throw Error('File storage consumer is unavailable');
    let entries;
    try {
      entries = await (directory
        ? files.selectFolders({ ...options, signal: controller.signal })
        : files.selectFiles({ ...options, signal: controller.signal }));
    } catch (error) {
      if (controller.signal.aborted) return null;
      throw error;
    }
    // Selection references are temporary: current settings persist paths.
    await Promise.all((entries ?? []).map(entry => files.releaseEntry(entry.id).catch(() => {})));
    return controller.signal.aborted ? null : entries?.map(entry => entry.path) ?? null;
  }
  return { async selectMedia(options: Omit<FileSelectionOptions, 'signal'>) {
      if (!files) throw Error('File storage consumer is unavailable');
      try {
        const result = await selectMediaPreview(files, { ...options, signal: controller.signal });
        if (controller.signal.aborted) { await result?.close(); return null; }
        if (result) {
          const release = result.close;
          const abort = () => { void result.close().catch(() => {}); };
          result.close = async () => { controller.signal.removeEventListener('abort', abort); await release(); };
          controller.signal.addEventListener('abort', abort, { once: true });
        }
        return result;
      }
      catch (error) { if (controller.signal.aborted) return null; throw error; }
    },
    selectFiles: (options?: Omit<FileSelectionOptions, 'signal'>) => select(false, options),
    selectFolders: (options?: Omit<FileSelectionOptions, 'signal' | 'filters'>) => select(true, options) };
}
