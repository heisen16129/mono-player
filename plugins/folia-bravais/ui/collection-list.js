const canonical = path => String(path ?? '').replaceAll('\\','/').replace(/\/+$/,'');
export function folderTreeRows(page, cards) {
  const root = canonical(page.key), caseInsensitive = /^[a-z]:|^\/\//i.test(root);
  const keyOf = path => caseInsensitive ? path.toLowerCase() : path;
  const children = new Map();
  const prefix = keyOf(root) + '/';
  for (const card of cards) {
    const path = canonical(card.raw?.path);
    if (!keyOf(path).startsWith(prefix)) continue;
    const directories = path.slice(root.length + 1).split('/').slice(0,-1).filter(part => part && part !== '..' && part !== '.');
    let parent = children, current = root;
    directories.forEach((title, depth) => {
      current += '/' + title;
      const key = keyOf(current);
      let row = parent.get(key);
      if (!row) parent.set(key, row = { kind:'folder', key:current, title, count:0, depth, children:new Map() });
      row.count++;
      parent = row.children;
    });
  }
  return [...children.values()];
}

export function mountCollectionList(panel, scroller, { onTrack, onLocate, onFolder, onHover, onVisibility, isCurrent, format, onFilter, onFold, onPlay, onEnqueue }) {
  const ol = scroller.firstElementChild, title = panel.querySelector('h2');
  const crumb = panel.querySelector('#all-songs-list-crumb'), meta = panel.querySelector('#all-songs-list-meta');
  const filter = panel.querySelector('#all-songs-list-filter');
  const play = panel.querySelector('#all-songs-list-play'), shuffle = panel.querySelector('#all-songs-list-shuffle');
  const enqueue = panel.querySelector('#all-songs-list-enqueue');
  let tracks = [], folders = [], rows = [], page, mode, opener, expanded = new Set(), from = -1, to = -1;
  const rowHeight = 44;
  const close = ({ restoreFocus = false } = {}) => {
    if (panel.hidden) return false;
    panel.hidden = true; onHover(null); onVisibility?.(false);
    if (restoreFocus) (opener || document.getElementById(mode === 'folders' ? 'folder-tree' : 'all-songs-list'))?.focus();
    opener = null;
    return true;
  };
  function flatten(tree) {
    return tree.flatMap(row => expanded.has(row.key) ? [row,...flatten([...row.children.values()])] : [row]);
  }
  function rebuild() {
    rows = mode === 'folders' ? flatten(folders) : tracks.filter(card => card.kind === 'track' || (page.kind === 'artist' && card.kind === 'album'));
    const songs = rows.filter(card => card.kind === 'track').length;
    meta.textContent = mode === 'folders' ? `${rows.length} 个文件夹` : page.kind === 'artist'
      ? `${songs} 首歌 · ${rows.length - songs} 张专辑` : `${songs} 首歌`;
    from = to = -1;
    ol.style.height = Math.max(rows.length,1) * rowHeight + 'px';
    paint();
  }
  function paint() {
    if (panel.hidden) return;
    const start = Math.max(0, Math.floor(scroller.scrollTop / rowHeight) - 4);
    const end = Math.min(rows.length, start + Math.ceil(scroller.clientHeight / rowHeight) + 8);
    if (from === start && to === end) {
      for (const button of ol.querySelectorAll('button[data-track-index]')) button.setAttribute('aria-current', String(isCurrent(rows[Number(button.dataset.trackIndex)])));
      return;
    }
    from = start; to = end;
    if (!rows.length) {
      const empty = document.createElement('li');
      empty.textContent = mode === 'folders' ? '没有子文件夹' : '没有歌曲';
      ol.replaceChildren(empty); return;
    }
    ol.replaceChildren(...rows.slice(from,to).map((card,offset) => {
      const index = from + offset, li = document.createElement('li'), button = document.createElement('button');
      li.style.top = index * rowHeight + 'px';
      li.setAttribute('aria-posinset',index + 1); li.setAttribute('aria-setsize',rows.length);
      button.type = 'button';
      button.className = 'bravais-list-row';
      const label = document.createElement('strong'), note = document.createElement('small');
      label.textContent = card.title;
      if (mode === 'folders') {
        button.classList.add('is-folder-row');
        li.style.paddingInlineStart = Math.min(card.depth,5) * 12 + 'px';
        note.textContent = card.count + ' 首';
        button.onclick = () => onFolder(card);
        if (card.children.size) {
          const toggle = document.createElement('button'), isOpen = expanded.has(card.key);
          toggle.type = 'button'; toggle.textContent = isOpen ? '⌄' : '›'; toggle.style.width = 'auto';
          toggle.setAttribute('aria-label', (isOpen ? '收起 ' : '展开 ') + card.title);
          toggle.setAttribute('aria-expanded',String(isOpen));
          toggle.onclick = () => { if (!expanded.delete(card.key)) expanded.add(card.key); rebuild(); };
          li.append(toggle);
        }
        button.append(label, note);
      } else if (card.kind === 'album') {
        const badge = document.createElement('span');
        badge.className = 'bravais-list-badge';
        badge.textContent = `专辑 · ${card.count}`;
        label.className = 'bravais-list-text';
        button.append(badge, label);
        button.onclick = () => onFolder(card);
      } else {
        button.dataset.trackIndex = String(index);
        button.setAttribute('aria-current',String(isCurrent(card)));
        note.textContent = card.subtitle;
        const badge = document.createElement('span'), text = document.createElement('span'), time = document.createElement('span');
        badge.className = 'bravais-list-badge';
        badge.textContent = String(index + 1).padStart(2, '0');
        text.className = 'bravais-list-text';
        text.append(label, note);
        time.className = 'bravais-list-time';
        if (card.raw.duration != null) time.textContent = format(card.raw.duration);
        button.append(badge, text, time);
        button.onclick = event => event.detail === 0 ? onTrack(card) : onLocate(card);
        button.ondblclick = () => onTrack(card);
        button.onpointerenter = button.onfocus = () => onHover(card);
        button.onpointerleave = button.onblur = () => onHover(null);
      }
      li.append(button); return li;
    }));
  }
  panel.querySelector('#all-songs-list-close').onclick = () => close({ restoreFocus: true });
  panel.querySelector('#all-songs-list-fold').onclick = onFold;
  filter.oninput = event => { if (!event.isComposing) onFilter(filter.value); };
  filter.oncompositionend = () => onFilter(filter.value);
  play.onclick = () => onPlay(false);
  shuffle.onclick = () => onPlay(true);
  enqueue.onclick = onEnqueue;
  scroller.addEventListener('scroll',paint,{passive:true});
  return {
    close, paint,
    update(nextPage, nextTracks, nextFolders, query, canShuffle, canEnqueue) {
      page = nextPage;
      const artist = page.kind === 'artist';
      crumb.textContent = page.title;
      title.textContent = mode === 'folders' ? '子文件夹' : page.title;
      if (filter.value !== query) filter.value = query;
      play.lastElementChild.textContent = artist ? '播放热门' : '播放全部';
      enqueue.lastElementChild.textContent = artist ? '热门歌曲加入队列' : '加入队列';
      play.disabled = !nextTracks.some(card => card.kind === 'track');
      shuffle.disabled = play.disabled || !canShuffle;
      enqueue.disabled = play.disabled || !canEnqueue;
      if (tracks === nextTracks && folders === nextFolders) return;
      tracks = nextTracks; folders = nextFolders;
      if (!panel.hidden) rebuild();
    },
    open(type, origin) {
      opener = origin;
      onHover(null); mode=type; expanded=new Set();
      const folderMode = mode === 'folders';
      title.textContent = folderMode ? '子文件夹' : page.title;
      filter.closest('.bravais-seam-filter-field').hidden = folderMode;
      play.closest('footer').hidden = folderMode;
      panel.hidden=false; onVisibility?.(true); scroller.scrollTop=0; rebuild(); scroller.focus();
    },
  };
}
