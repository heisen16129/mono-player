import { shallowRef } from 'vue';
import type { SourceSearchUIService, SourceSearchDialogSession } from './types';

export function createSourceSearchUI(): SourceSearchUIService {
  const dialogs = shallowRef<readonly SourceSearchDialogSession[]>([]);
  const sessions = new Map<number, SourceSearchDialogSession>();
  let sequence = 0, disposed = false;
  const publish = () => { dialogs.value = [...sessions.values()]; };
  const remove = (id: number) => { if (sessions.delete(id)) publish(); };
  return {
    dialogs,
    open(options) {
      if (disposed) throw Error('Source search UI has stopped');
      const id = ++sequence;
      sessions.set(id, { id, options: { ...options } }); publish();
      return {
        update(options) {
          if (disposed || !sessions.has(id)) return;
          sessions.set(id, { id, options: { ...options } }); publish();
        },
        close() { remove(id); },
      };
    },
    dismiss(id) {
      const dialog = sessions.get(id);
      if (!dialog) return;
      remove(id);
      dialog.options.close();
    },
    dispose() { disposed = true; sessions.clear(); publish(); },
  };
}
