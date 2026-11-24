import type { ScanDialogService, ScanDialogSnapshot, ScanFolderSelection } from '../../../packages/plugin-contracts/src/scan-dialog';

const idle = Object.freeze({ running: false, canceling: false, progress: null });
export function createScanDialogService(selectFolder?: ScanDialogService['selectFolder']): ScanDialogService & { dispose(): void } {
  let snapshot: ScanDialogSnapshot = Object.freeze({ session: 0, open: false, folders: Object.freeze([]), task: idle });
  let active = true, selection: ScanFolderSelection | undefined, selectionSnapshot: ScanDialogSnapshot | undefined;
  const listeners = new Set<() => void>();
  function assertActive() { if (!active) throw new Error('Scan dialog service has stopped'); }
  function publish(patch: Partial<ScanDialogSnapshot>) {
    assertActive();
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof ScanDialogSnapshot] === value)) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of [...listeners]) listener();
  }
  const current = (handle: ScanFolderSelection) => active && selection === handle && selectionSnapshot === snapshot && !snapshot.task.running;
  return {
    async selectFolder(title, signal) {
      assertActive();
      if (!selectFolder) throw Error('Scan folder selection is unavailable');
      const path = await selectFolder(title, signal);
      return active && !signal?.aborted ? path : null;
    },
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    open(paths) {
      assertActive();
      if (snapshot.task.running && snapshot.open) return;
      selection = undefined; selectionSnapshot = undefined;
      publish({ session: snapshot.session + 1, open: true,
        folders: snapshot.task.running && snapshot.folders.length ? snapshot.folders : Object.freeze(paths.map(path => Object.freeze({ path, checked: false }))) });
    },
    close() { assertActive(); if (!snapshot.task.running) { selection = undefined; selectionSnapshot = undefined; publish({ open: false }); } },
    setChecked(path, checked) {
      assertActive(); if (snapshot.task.running || !snapshot.folders.some(folder => folder.path === path && folder.checked !== checked)) return;
      publish({ folders: Object.freeze(snapshot.folders.map(folder => folder.path === path ? Object.freeze({ path, checked }) : folder)) });
    },
    remove(path) { assertActive(); if (!snapshot.task.running && snapshot.folders.some(folder => folder.path === path)) publish({ folders: Object.freeze(snapshot.folders.filter(folder => folder.path !== path)) }); },
    beginSelection() {
      assertActive(); if (!snapshot.open || snapshot.task.running) return null;
      selection = Object.freeze({ token: Symbol('scan-folder-selection') }); selectionSnapshot = snapshot; return selection;
    },
    isSelectionCurrent: current,
    acceptSelection(handle, path) {
      if (!current(handle)) return false;
      selection = undefined; selectionSnapshot = undefined;
      if (!snapshot.folders.some(folder => folder.path === path)) publish({ folders: Object.freeze([...snapshot.folders, Object.freeze({ path, checked: true })]) });
      return true;
    },
    updateTask(task) {
      assertActive();
      if (snapshot.task.running === task.running && snapshot.task.canceling === task.canceling && snapshot.task.progress === task.progress) return;
      publish({ task: Object.freeze({ ...task, progress: task.progress ? Object.freeze({ ...task.progress }) : null }) });
    },
    completeScan(session) { assertActive(); if (session === snapshot.session) publish({ open: false }); },
    dispose() {
      if (!active) return;
      active = false; selection = undefined; selectionSnapshot = undefined; listeners.clear();
      snapshot = Object.freeze({ session: snapshot.session + 1, open: false, folders: Object.freeze([]), task: idle });
    },
  };
}
