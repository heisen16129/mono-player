import { readSetting } from '../../plugin-host/ui/featureSettings';
import { onScopeDispose, ref, shallowRef, watch } from 'vue';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';
import type { LibraryScanProgress } from '../../../packages/plugin-contracts/src/library';
import { resolveLocale } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import { getErrorMessage } from '../../utils/error';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../library';
import type {} from '../navigation';

export function useScanActions(service: ScanDialogService) {
  const ctx = usePluginContext(), player = usePlayerStore();
  const dialogs = shallowRef(service), library = shallowRef(ctx['mono.library']);
  const libraryService = async () => library.value;
  const isConfirmingScan = ref(false);
  const scanProgress = shallowRef<LibraryScanProgress | null>(null);
  const isCancelingScan = ref(false);
  let unlistenScanProgress: (()=>void) | null = null;
  let scanProgressReady: Promise<boolean> | undefined;
  let disposed=false,listenerGeneration=0,scanSubmitted=false,scanGeneration=0,confirmingTask=false;
  const selectionController = new AbortController();
  onScopeDispose(() => selectionController.abort());
  watch(library,()=>{
    stopScanProgressListeners();
    if(!confirmingTask){isConfirmingScan.value=false;isCancelingScan.value=false;scanProgress.value=null;}
    if(library.value)void startScanProgressListeners().catch(error=>{if(!disposed)console.warn('[Scan] Task snapshot unavailable',error);});
  },{flush:'sync',immediate:true});

  watch(() => ({ dialog: dialogs.value, running: isConfirmingScan.value, canceling: isCancelingScan.value, progress: scanProgress.value }),
    ({ dialog, ...task }) => { dialog?.updateTask(task); }, { immediate: true, flush: 'sync' });

  function localScanUnavailableMessage() {
    return resolveLocale(readSetting('locale')) === 'en-US'
      ? 'Folder selection or library scanning service is unavailable.'
      : '文件夹选择或曲库扫描服务不可用。';
  }

  async function addScanFolder() {
    if (disposed || isConfirmingScan.value) return;
    if (!dialogs.value || !library.value) {
      player.error = localScanUnavailableMessage();
      return;
    }

    const provider = dialogs.value, selection = provider?.beginSelection();
    if (!provider || !selection) return;
    try {
      const selected = await provider.selectFolder(
        resolveLocale(readSetting('locale')) === 'en-US' ? 'Add scan folder' : '添加扫描文件夹', selectionController.signal);
      if (disposed || dialogs.value !== provider || typeof selected !== 'string') return;
      provider.acceptSelection(selection, selected);
    } catch (error) {
      if (!disposed && dialogs.value === provider && provider.isSelectionCurrent(selection)) player.error = getErrorMessage(error);
    }
  }

  async function removeScanFolder(path: string) {
    if (disposed || isConfirmingScan.value) return;
    const provider = dialogs.value, snapshot = provider?.getSnapshot();
    if (!provider || !snapshot?.open) return;
    const remaining = snapshot.folders.filter((folder) => folder.path !== path);
    try { await player.setMusicDirs(remaining.map((folder) => folder.path)); }
    catch { return; }
    if(disposed)return;
    if (dialogs.value === provider && provider.getSnapshot() === snapshot) provider.remove(path);
    const navigation = ctx.get('mono.navigation');
    if (navigation?.getSnapshot().activeFolderPath === path) navigation.update({ activeFolderPath: null });
  }

  function updateScanFolderChecked(path: string, checked: boolean) {
    if (!disposed) dialogs.value?.setChecked(path, checked);
  }

  async function confirmScanFolders() {
    if (disposed || confirmingTask || isConfirmingScan.value) return;

    const dialog = dialogs.value, snapshot = dialog?.getSnapshot();
    if (!dialog || !snapshot?.open) return;
    confirmingTask=true;
    scanGeneration++;
    const folders = snapshot.folders.filter((folder) => folder.checked).map((folder) => folder.path);
    isConfirmingScan.value = true;
    isCancelingScan.value = false;
    scanProgress.value = { running: true, canceling: false, currentFolder: '', completedFolders: 0, totalFolders: folders.length, scannedTracks: 0 };
    const provider=library.value;
    try {
      try { await player.setMusicDirs(snapshot.folders.map(folder => folder.path)); }
      catch { return; }
      if (disposed || library.value !== provider || isCancelingScan.value) return;
      if (!folders.length) { if (dialogs.value === dialog) dialog.completeScan(snapshot.session); return; }
      const listening=await startScanProgressListeners();
      if (disposed || !listening || isCancelingScan.value) return;
      scanSubmitted = true;
      await player.scanLibraries(folders, canceled => {
        if (disposed || library.value !== provider || dialogs.value !== dialog) return;
        if (!canceled) dialog.completeScan(snapshot.session);
        isConfirmingScan.value = false;
        isCancelingScan.value = false;
        scanProgress.value = null;
      });
    } catch (err) {
      if(!disposed && library.value===provider)player.error = getErrorMessage(err);
    } finally {
      confirmingTask=false;
      scanSubmitted = false;
      isConfirmingScan.value = false;
      isCancelingScan.value = false;
      scanProgress.value = null;
    }
  }

  async function cancelScanFolders() {
    if (disposed || !isConfirmingScan.value || isCancelingScan.value) return;
    if(!confirmingTask && !player.isLibraryScanning())return;
    isCancelingScan.value = true;
    if (!scanSubmitted) return;
    const generation = scanGeneration, provider = library.value;
    try {
      await player.cancelLibraryScan();
    } catch (err) {
      if(!disposed && generation === scanGeneration && library.value === provider && isConfirmingScan.value) {
        isCancelingScan.value = false;
        player.error = getErrorMessage(err);
      }
    }
  }

  function startScanProgressListeners() {
    if (scanProgressReady) return scanProgressReady;
    scanProgressReady = connectScanProgress().catch(error => {
      if (scanProgressReady === ready) stopScanProgressListeners();
      throw error;
    });
    const ready = scanProgressReady;
    return ready;
  }

  async function connectScanProgress() {
    if (!library.value || disposed) return false;
    const generation=listenerGeneration,provider=await libraryService();
    const current=()=>!disposed && generation===listenerGeneration && library.value===provider;
    if(!current())return false;
    let progressVersion=0;
    const apply=(payload:LibraryScanProgress)=>{
      scanProgress.value = payload;
      if(!confirmingTask){isConfirmingScan.value=payload.running;isCancelingScan.value=payload.canceling;scanSubmitted=player.isLibraryScanning();}
    };
    const stop=await provider.onScanProgress(progress=>{if(current()){progressVersion++;apply(progress);}}, () => {
      if (current()) stopScanProgressListeners();
    });
    if(!current()){stop();return false;}
    unlistenScanProgress=stop;
    const version=progressVersion,progress=await provider.scanState();
    if(!current())return false;
    if(version===progressVersion && (progress.running || !confirmingTask))apply(progress);
    return true;
  }

  function stopScanProgressListeners() {
    listenerGeneration++;
    scanProgressReady = undefined;
    unlistenScanProgress?.();
    unlistenScanProgress = null;
  }

  onScopeDispose(()=>{disposed=true;stopScanProgressListeners();});

  return {
    addScanFolder,
    cancelScanFolders,
    confirmScanFolders,
    isConfirmingScan,
    isCancelingScan,
    removeScanFolder,
    updateScanFolderChecked,
  };
}
