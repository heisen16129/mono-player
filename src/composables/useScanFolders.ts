import { onScopeDispose, ref, shallowRef,watch, type Ref } from 'vue';
import type { ScanDialogService } from '../../packages/plugin-contracts/src/scan-dialog';
import { useScanDialogState } from '../plugins/scan-dialog/useDialogState';
import type {CoreLibrary,LibraryScanProgress} from '../../packages/plugin-contracts/src/library';
import type { PlaybackQueueSnapshot } from '../../packages/plugin-contracts/src/playback';
import { resolveLocale } from '../i18n';
import type { usePlayerStore } from '../stores/player';
import { getErrorMessage } from '../utils/error';

type PlayerStore = ReturnType<typeof usePlayerStore>;

interface ScanFoldersOptions {
  dialogs: Readonly<Ref<ScanDialogService | undefined>>;
  library:Readonly<Ref<CoreLibrary|undefined>>;
  libraryService:()=>Promise<CoreLibrary>;
  activeFolderPath: Ref<string | null>;
  player: PlayerStore;
  onPlaybackSnapshot: (snapshot: PlaybackQueueSnapshot) => void;
}

export function useScanFolders({ dialogs,library,libraryService,activeFolderPath, player,onPlaybackSnapshot }: ScanFoldersOptions) {
  const { isScanDialogOpen, scanFolders, scanProgressText } = useScanDialogState(() => dialogs.value, () => resolveLocale(player.settings.locale));
  const isConfirmingScan = ref(false);
  const pendingRecentFolderPath = ref<string | null>(null);
  const scanProgress = shallowRef<LibraryScanProgress | null>(null);
  const isCancelingScan = ref(false);
  let unlistenScanProgress: (()=>void) | null = null;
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
    return resolveLocale(player.settings.locale) === 'en-US'
      ? 'Folder selection or library scanning service is unavailable.'
      : '文件夹选择或曲库扫描服务不可用。';
  }

  async function chooseFolder() {
    if(disposed)return;
    if (!dialogs.value || !library.value) {
      player.error = localScanUnavailableMessage();
      return;
    }

    const provider = dialogs.value;
    if (!provider) return;
    const selected = await provider.selectFolder(
      resolveLocale(player.settings.locale) === 'en-US' ? 'Select music folder' : '选择音乐文件夹', selectionController.signal);
    if(disposed || dialogs.value !== provider)return;
    if (typeof selected === 'string') {
      const result=await player.scanLibrary(selected);
      if(!disposed && result?.playbackSnapshot)onPlaybackSnapshot(result.playbackSnapshot);
    }
  }

  function openScanDialog() {
    if (disposed) return;
    const musicDirs = Array.isArray(player.settings.musicDirs) ? player.settings.musicDirs : [];
    pendingRecentFolderPath.value = null;
    dialogs.value?.open(musicDirs);
  }

  function closeScanDialog() {
    if (!disposed) dialogs.value?.close();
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
        resolveLocale(player.settings.locale) === 'en-US' ? 'Add scan folder' : '添加扫描文件夹', selectionController.signal);
      if (disposed || dialogs.value !== provider || typeof selected !== 'string') return;
      if (provider.acceptSelection(selection, selected)) pendingRecentFolderPath.value = selected;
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
    if (activeFolderPath.value === path) {
      activeFolderPath.value = null;
    }
  }

  function updateScanFolderChecked(path: string, checked: boolean) {
    if (!disposed) dialogs.value?.setChecked(path, checked);
  }

  async function confirmScanFolders() {
    if (disposed || isConfirmingScan.value) return;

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
      const result = await player.scanLibraries(folders);
      if(disposed || library.value!==provider)return;
      if(result?.playbackSnapshot)onPlaybackSnapshot(result.playbackSnapshot);
      if (result && !result.canceled && dialogs.value === dialog) dialog.completeScan(snapshot.session);
      pendingRecentFolderPath.value = null;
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

  async function startScanProgressListeners() {
    if (!library.value || disposed) return false;
    stopScanProgressListeners();
    const generation=listenerGeneration,provider=await libraryService();
    const current=()=>!disposed && generation===listenerGeneration && library.value===provider;
    if(!current())return false;
    let progressVersion=0;
    const apply=(payload:LibraryScanProgress)=>{
      scanProgress.value = payload;
      if(!confirmingTask){isConfirmingScan.value=payload.running;isCancelingScan.value=payload.canceling;scanSubmitted=player.isLibraryScanning();}
    };
    const stop=await provider.onScanProgress(progress=>{if(current()){progressVersion++;apply(progress);}});
    if(!current()){stop();return false;}
    unlistenScanProgress=stop;
    const version=progressVersion,progress=await provider.scanState();
    if(!current())return false;
    if(version===progressVersion && (progress.running || !confirmingTask))apply(progress);
    return true;
  }

  function stopScanProgressListeners() {
    listenerGeneration++;
    unlistenScanProgress?.();
    unlistenScanProgress = null;
  }

  onScopeDispose(()=>{disposed=true;stopScanProgressListeners();});

  return {
    addScanFolder,
    cancelScanFolders,
    chooseFolder,
    closeScanDialog,
    confirmScanFolders,
    isConfirmingScan,
    isCancelingScan,
    isScanDialogOpen,
    openScanDialog,
    removeScanFolder,
    scanFolders,
    scanProgressText,
    updateScanFolderChecked,
  };
}
