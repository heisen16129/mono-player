export function createTransportQueue({ report, changed }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'transport-queue-panel';
  dialog.setAttribute('aria-label', '播放队列');
  dialog.innerHTML = '<header><h2>播放队列</h2><button type="button" aria-label="关闭播放队列">×</button></header>' +
    '<p role="status"></p><ol></ol><footer><button type="button">上一页</button><span></span><button type="button">下一页</button></footer>';
  document.body.append(dialog);
  const status = dialog.querySelector('p'), list = dialog.querySelector('ol');
  const previous = dialog.querySelector('footer button:first-child'), next = dialog.querySelector('footer button:last-child');
  let queue, snapshot, page = 0, stamp = 0, timer;
  const methods = ['readQueue', 'setPlaybackMode', 'playQueueIndex', 'startQueue'];
  const can = method => methods.includes(method) && Object.hasOwn(queue?.descriptor?.methods ?? {}, method);

  function render() {
    const tracks = snapshot?.tracks ?? [];
    const pageSize = 80, pages = Math.max(1, Math.ceil(tracks.length / pageSize));
    page = Math.max(0, Math.min(page, pages - 1));
    const start = page * pageSize;
    status.textContent = tracks.length ? '' : '队列为空';
    list.replaceChildren(...tracks.slice(start, start + pageSize).map((track, index) => {
      const li = document.createElement('li'), button = document.createElement('button');
      button.type = 'button'; button.textContent = track.title || '未命名歌曲';
      button.disabled = !can('playQueueIndex');
      button.onclick = () => {
        dialog.close();
        void queue.call('playQueueIndex', { index: start + index }).catch(report);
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
    async cycleMode() {
      if (!can('setPlaybackMode')) return;
      const modes = ['order', 'fixed', 'repeat', 'shuffle', 'once'];
      const mode = modes[(modes.indexOf(snapshot?.playbackMode) + 1) % modes.length];
      try { await queue.call('setPlaybackMode', { playbackMode: mode }); await read(); }
      catch (error) { report(error); }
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