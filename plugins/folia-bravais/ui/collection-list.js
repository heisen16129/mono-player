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

export function mountCollectionList(panel, scroller, { onTrack, onFolder, onHover, onVisibility, isCurrent }) {
  const ol = scroller.firstElementChild, title = panel.querySelector('h2');
  let tracks = [], folders = [], rows = [], mode, opener, expanded = new Set(), from = -1, to = -1;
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
    rows = mode === 'folders' ? flatten(folders) : tracks.filter(card => card.kind === 'track');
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
      const label = document.createElement('strong'), note = document.createElement('small');
      label.textContent = card.title;
      if (mode === 'folders') {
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
      } else {
        button.dataset.trackIndex = String(index);
        button.setAttribute('aria-current',String(isCurrent(card)));
        note.textContent = card.subtitle;
        button.onclick = () => onTrack(card);
        button.onpointerenter = button.onfocus = () => onHover(card);
        button.onpointerleave = button.onblur = () => onHover(null);
      }
      button.append(label,note); li.append(button); return li;
    }));
  }
  panel.querySelector('#all-songs-list-close').onclick = () => close({ restoreFocus: true });
  scroller.addEventListener('scroll',paint,{passive:true});
  return {
    close, paint,
    update(nextTracks, nextFolders) {
      if (tracks === nextTracks && folders === nextFolders) return;
      tracks = nextTracks; folders = nextFolders;
      if (!panel.hidden) rebuild();
    },
    open(type, origin) {
      opener = origin;
      onHover(null); mode=type; expanded=new Set();
      title.textContent = mode === 'folders' ? '子文件夹' : '歌曲列表';
      panel.hidden=false; onVisibility?.(true); scroller.scrollTop=0; rebuild(); scroller.focus();
    },
  };
}
