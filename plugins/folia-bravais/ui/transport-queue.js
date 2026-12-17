function queueIdentity(value) {
  const slash = String.fromCharCode(92);
  return typeof value !== 'string' ? null : (value[1] === ':' || value.startsWith(slash.repeat(2)))
    ? value.split(slash).join('/').toLowerCase() : value;
}
// Only reject positions we can prove have no target. Mono still selects the
// actual track, including the queued-next override and the shuffled order.
export function canStepQueue(snapshot, method, path) {
  const sources = snapshot?.sources;
  if (!Array.isArray(sources) || !sources.some(source => typeof source === 'string' && source.length)) return false;
  if (method === 'previous' && snapshot.playbackMode === 'once') return false;
  if (snapshot.playbackMode !== 'order') return true;
  const current = queueIdentity(snapshot.currentSource || path);
  const i = Number.isInteger(snapshot.currentIndex) && snapshot.currentIndex >= 0 && snapshot.currentIndex < sources.length
    ? snapshot.currentIndex : (current ? sources.findIndex(source => queueIdentity(source) === current) : -1);
  if (i < 0) return true; // A detached direct play can still have an explicit next item.
  return method === 'previous' ? i > 0 : i < sources.length - 1;
}

export function createTransportQueue({ report, playTrack, changed }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'transport-queue-panel';
  dialog.setAttribute('aria-label', '播放队列');
  dialog.innerHTML = '<header><h2>播放队列</h2><button type="button" aria-label="关闭播放队列">×</button></header>' +
    '<p role="status"></p><ol></ol><footer><button type="button">上一页</button><span></span><button type="button">下一页</button></footer>';
  document.body.append(dialog);
  const status = dialog.querySelector('p'), list = dialog.querySelector('ol');
  const previous = dialog.querySelector('footer button:first-child'), next = dialog.querySelector('footer button:last-child');
  let queue, snapshot, page = 0, stamp = 0, timer, changingMode = false;
  const methods = ['readQueue', 'setPlaybackMode', 'replaceQueue', 'startQueue', 'previous', 'next'];
  const can = method => methods.includes(method) && Object.hasOwn(queue?.descriptor?.methods ?? {}, method);

  function render() {
    const tracks = snapshot?.tracks ?? [];
    const pageSize = 80, pages = Math.max(1, Math.ceil(tracks.length / pageSize));
    page = Math.max(0, Math.min(page, pages - 1));
    const start = page * pageSize;
    status.textContent = tracks.length ? '' : '队列为空';
    list.replaceChildren(...tracks.slice(start, start + pageSize).map(track => {
      const li = document.createElement('li'), button = document.createElement('button');
      button.type = 'button'; button.textContent = track.title || '未命名歌曲';
      button.disabled = !track.path;
      button.onclick = () => {
        dialog.close();
        void playTrack(track);
      };
      li.append(button);
      return li;
    }));
    previous.disabled = page === 0; next.disabled = page + 1 >= pages;
    dialog.querySelector('footer span').textContent = (page + 1) + ' / ' + pages;
  }
  async function read() {
    if (!can('readQueue')) return;
    const request = ++stamp;
    try {
      const value = await queue.call('readQueue', {});
      if (request !== stamp) return;
      snapshot = value;
      if (dialog.open) render();
      changed(snapshot);
    } catch (error) {
      if (request !== stamp) return;
      if (dialog.open) status.textContent = '暂时无法读取播放队列';
      report(error);
    }
  }
  dialog.querySelector('header button').onclick = () => dialog.close();
  previous.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  return {
    can,
    canStep(method, path) { return can(method) && canStepQueue(snapshot,method,path); },
    refresh: read,
    setQueue(handle) { queue = handle; if (!can('readQueue')) return; void read(); },
    open() {
      if (!can('readQueue') || dialog.open) return;
      page = 0;
      dialog.showModal();
      if (snapshot) render();
      else status.textContent = '正在读取播放队列…';
      void read();
    },
    get mode() { return snapshot?.playbackMode; },
    get snapshot() { return snapshot; },
    get modeBusy() { return changingMode; },
    neighbors(path) {
      const slash = String.fromCharCode(92);
      const source = value => typeof value !== 'string' ? null : (value[1] === ':' || value.startsWith(slash.repeat(2))) ? value.split(slash).join('/').toLowerCase() : value;
      const tracks = snapshot?.tracks ?? [];
      if (!path || !tracks.length || snapshot.playbackMode === 'shuffle') return {};
      const advertised = snapshot.currentIndex;
      const key = source(path);
      const match = track => source(track?.path ?? track?.source) === key;
      const index = Number.isInteger(advertised) && match(tracks[advertised]) ? advertised : tracks.findIndex(match);
      if (index < 0) return {};
      const loop = snapshot.playbackMode === 'repeat' && tracks.length > 1;
      return {
        previousTitle: (tracks[index - 1] ?? (loop ? tracks.at(-1) : null))?.title,
        nextTitle: (tracks[index + 1] ?? (loop ? tracks[0] : null))?.title,
      };
    },
    async cycleMode(onError = report, modes = ['order', 'fixed', 'repeat', 'shuffle', 'once']) {
      if (!can('setPlaybackMode') || changingMode || !snapshot?.playbackMode) return;
      const mode = modes[(modes.indexOf(snapshot.playbackMode) + 1) % modes.length];
      changingMode = true;
      changed(snapshot);
      try { await queue.call('setPlaybackMode', { playbackMode: mode }); await read(); }
      catch (error) { onError(error); }
      finally { changingMode = false; if (queue && snapshot) changed(snapshot); }
    },
    changed(value) {
      if (Array.isArray(value?.tracks) && typeof value.playbackMode === 'string') {
        stamp++; clearTimeout(timer); snapshot = value;
        if (dialog.open) render();
        changed(snapshot); return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { void read(); }, 100);
    },
    dispose() {
      stamp++; queue = undefined; clearTimeout(timer);
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}