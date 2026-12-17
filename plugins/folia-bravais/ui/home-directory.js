// Local batch directory, following Folia BravaisHomeDirectory.
export const directoryTitles = { home:'文件夹', albums:'专辑', artists:'艺人' };
const trimPath = value => String(value ?? '').replaceAll('\\','/').replace(/\/+$/,'');
const pathKey = value => /^(?:[a-z]:|\/\/)/i.test(value) ? value.toLowerCase() : value;
const compare = (a,b) => a.title.localeCompare(b.title, 'zh-CN', { numeric:true });
const trackKey = track => pathKey(trimPath(track.path));
export const directoryCardKey = card => card.kind === 'folder' ? pathKey(trimPath(card.key)) :
  card.kind === 'artist' && card.key == null ? 'unknown' :
  ['album','artist'].includes(card.kind) ? 'name:'+String(card.key).trim() : null;
export function directoryRows(kind, tracks, directories = []) {
  const roots = new Map();
  function rowOf(parent, key, title) {
    if (!parent.has(key)) parent.set(key, { key, title, tracks:new Map(), children:new Map() });
    return parent.get(key);
  }
  if (kind === 'home') {
    for (const dir of directories) {
      const path = trimPath(dir);
      if (path || dir === '/') Object.assign(rowOf(roots,pathKey(path),path.split('/').at(-1) || '/'), { path, registeredPath:dir });
    }
    for (const track of tracks) {
      const path = trimPath(track.path), key = trackKey(track);
      if (!key) continue;
      for (const root of roots.values()) {
        const prefix = root.key + '/';
        if (!key.startsWith(prefix)) continue;
        root.tracks.set(key,track);
        let parent = root, full = root.path;
        for (const part of path.slice(prefix.length).split('/').slice(0,-1)) {
          if (!part || part === '.' || part === '..') continue;
          full += '/' + part;
          parent = rowOf(parent.children,pathKey(full),part);
          parent.tracks.set(key,track);
        }
      }
    }
  } else {
    for (const track of tracks) {
      const key = trackKey(track);
      if (!key) continue;
      const names = kind === 'albums' ? [track.album?.trim()].filter(Boolean) :
        (Array.isArray(track.artist) ? track.artist : String(track.artist ?? '').split(/[\/,;&|_、，；]/))
          .map(name => name.trim()).filter(Boolean);
      if (kind === 'artists' && !names.length) rowOf(roots,'unknown','未知歌手').tracks.set(key,track);
      for (const name of names) rowOf(roots,'name:'+name,name).tracks.set(key,track);
    }
  }
  return [...roots.values()].sort(compare);
}
const glyphs = {
  back:'<path d="m15 18-6-6 6-6"/>', down:'<path d="m6 9 6 6 6-6"/>', right:'<path d="m9 18 6-6-6-6"/>',
  filter:'<path d="M4 7h16M7 12h10m-7 5h4"/>',
  play:'<path d="M6 4.5a1 1 0 0 1 1.5-.86l13 7.5a1 1 0 0 1 0 1.72l-13 7.5A1 1 0 0 1 6 19.5z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', clear:'<path d="m6 6 12 12M6 18 18 6"/>',
  remove:'<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6m4-6v6"/>',
  check:'<path d="m5 12 4 4L19 6"/>', mixed:'<path d="M5 12h14"/>',
};
const icon = (name, cls = '') => '<svg class="'+cls+'" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+'</svg>';
const checkboxMark = '<span class="bravais-dir-check" aria-hidden="true">'+icon('check','is-check')+icon('mixed','is-minus')+'</span>';
const action = (name, label, options = '') => '<button type="button" data-'+name+' class="bravais-chrome-button '+options+'">'+icon(name==='create'?'plus':name)+'<span>'+label+'</span></button>';
export function mountHomeDirectory(parent, { load, play, create, remove, changed, failed }) {
  const panel = document.createElement('section');
  panel.id = 'folia-home-directory'; panel.hidden = true;
  panel.setAttribute('aria-labelledby','folia-directory-title');
  panel.innerHTML = '<header class="bravais-seam-crumbs"><button class="bravais-seam-back" type="button" data-close aria-label="返回书库">'+icon('back')+'</button><span>书库 › 目录</span><button class="bravais-seam-level" type="button" data-fold>折叠</button></header>' +
    '<div class="bravais-seam-filter-field is-panel"><label class="bravais-seam-filter-line">'+icon('filter','bravais-seam-filter-icon')+
    '<input type="search" placeholder="过滤当前页" aria-label="过滤当前页" maxlength="150"></label></div><div><h2 class="bravais-panel-title" id="folia-directory-title"></h2><p class="bravais-seam-meta" data-count role="status"></p></div>' +
    '<label class="bravais-dir-select is-all" data-all><input type="checkbox">'+checkboxMark+'<span class="bravais-dir-text"><strong>全选</strong></span></label><div data-rows></div>' +
    '<footer class="bravais-seam-actions is-directory">'+action('play','','is-primary')+action('create','新建歌单')+
      '<div data-secondary>'+action('remove','从音乐库移除','is-danger')+action('clear','清空选择')+'</div></footer>' +
    '<div hidden data-create-form><label>歌单名称 <input maxlength="120" type="text"></label><button type="button" data-confirm-create>创建</button><button type="button" data-cancel>取消</button></div>';
  parent.append(panel);
  const q = selector => panel.querySelector(selector);
  const filter = q('[type=search]'), rows = q('[data-rows]'), all = q('[data-all] input');
  const form = q('[data-create-form]'), name = q('[type=text]'), heading = q('h2');
  const playButton = q('[data-play]'), createButton = q('[data-create]');
  const removeButton = q('[data-remove]'), clearButton = q('[data-clear]'), confirmCreate = q('[data-confirm-create]');
  removeButton.disabled = true;
  removeButton.title = '仅支持移除完整的已导入目录';
  let current, busy = false, removalAvailable = false;
  const flatten = (items, depth = 0) => items.flatMap(row => [[row,depth], ...flatten([...row.children.values()].sort(compare),depth+1)]);
  function matching(state) {
    const needle = filter.value.trim().toLocaleLowerCase();
    if (needle) return flatten(state.rows).filter(([row]) => row.title.toLocaleLowerCase().includes(needle));
    function visit(items, depth = 0) {
      return items.flatMap(row => [[row,depth], ...(state.expanded.has(row.key) ? visit([...row.children.values()].sort(compare),depth+1) : [])]);
    }
    return visit(state.rows);
  }
  function select(box, set, selection) {
    let checked = 0;
    for (const key of set.keys()) if (selection.has(key)) checked++;
    box.checked = set.size > 0 && checked === set.size;
    box.indeterminate = checked > 0 && checked < set.size;
  }
  function assign(state, set, checked) {
    for (const [key, track] of set) {
      if (checked) state.selection.set(key,track);
      else state.selection.delete(key);
    }
  }
  const isSelected = (state,row) => Boolean(row?.tracks.size &&
    (state.kind === 'home' ? [...row.tracks.keys()].every(key => state.selection.has(key)) : state.groups.has(row.key)));
  function assignRows(state, entries, checked) {
    if (state.kind === 'home') {
      for (const [row] of entries) {
        assign(state,row.tracks,checked);
        if (row.registeredPath) {
          if (checked && row.tracks.size) state.explicitRoots.add(row);
          else state.explicitRoots.delete(row);
        }
      }
      for (const root of state.explicitRoots) if (!isSelected(state,root)) state.explicitRoots.delete(root);
    } else {
      for (const [row] of entries) {
        if (checked) state.groups.add(row.key);
        else state.groups.delete(row.key);
      }
      state.selection.clear();
      for (const row of state.rows) if (state.groups.has(row.key)) assign(state,row.tracks,true);
    }
  }
  function selectedRoots(state) {
    if (state.kind !== 'home') return [];
    const folders = [...state.explicitRoots].filter(row => isSelected(state,row));
    const covered = new Set(folders.flatMap(row => [...row.tracks.keys()]));
    return covered.size === state.selection.size ? folders.map(row => row.registeredPath) : [];
  }
  function controls(state) {
    const tracks = state.selection.size, count = state.entries.reduce((n,[row]) => n + Number(isSelected(state,row)),0);
    const unit = state.kind === 'albums' ? '张专辑' : state.kind === 'artists' ? '位艺人' : '个文件夹';
    q('[data-count]').textContent = state.status || ('已选 '+count+'/'+state.entries.length+' '+unit+' · '+tracks+' 首歌曲');
    if (state.kind === 'home') select(all,state.visibleTracks,state.selection);
    else {
      all.checked = count > 0 && count === state.entries.length;
      all.indeterminate = count > 0 && !all.checked;
    }
    all.disabled = busy || !state.visibleTracks.size;
    for (const button of [playButton,createButton,confirmCreate]) button.disabled = busy || !tracks;
    playButton.lastElementChild.textContent = '播放'+tracks+'首';
    removeButton.hidden = state.kind !== 'home';
    removeButton.disabled = busy || !removalAvailable || !selectedRoots(state).length;
    clearButton.hidden = !tracks;
    clearButton.disabled = busy;
    q('[data-secondary]').hidden = removeButton.hidden && clearButton.hidden;
    for (const [box,row] of state.boxes) {
      box.disabled = busy || !row.tracks.size;
      if (state.kind === 'home') select(box,row.tracks,state.selection);
      else box.checked = isSelected(state,row);
    }
  }
  function paint(state) {
    state.entries = matching(state);
    state.matches = new Set(state.entries.map(([row]) => row.key));
    state.visibleTracks = new Map();
    state.boxes = [];
    state.toggles.clear();
    const content = document.createDocumentFragment();
    for (const [row,depth] of state.entries) {
      for (const [key,track] of row.tracks) state.visibleTracks.set(key,track);
      const line = document.createElement('div'); line.className = 'folia-directory-row bravais-dir-row';
      line.style.paddingInlineStart = Math.min(depth,8)*14+'px';
      if (state.kind === 'home' && row.children.size) {
        const toggle = document.createElement('button'); toggle.type='button';
        const expanded = state.expanded.has(row.key);
        toggle.className = 'bravais-dir-toggle'; toggle.innerHTML = icon(expanded ? 'down' : 'right'); toggle.disabled = Boolean(filter.value.trim());
        toggle.setAttribute('aria-expanded',String(expanded)); toggle.setAttribute('aria-label',(expanded?'收起 ':'展开 ')+row.title);
        toggle.onclick = () => {
          if (!state.expanded.delete(row.key)) state.expanded.add(row.key);
          paint(state); state.toggles.get(row.key)?.focus();
        };
        state.toggles.set(row.key,toggle);
        line.append(toggle);
      } else if (state.kind === 'home') {
        const spacer = document.createElement('span'); spacer.className = 'folia-directory-indent'; line.append(spacer);
      }
      const label = document.createElement('label'), box = document.createElement('input'), text = document.createElement('span');
      const title = document.createElement('strong'), sub = document.createElement('small');
      label.className = 'bravais-dir-select';
      text.className = 'bravais-dir-text';
      title.textContent = row.title; sub.textContent = '子树共 '+row.tracks.size+' 首歌曲';
      box.type='checkbox'; box.onchange = () => { assignRows(state,[[row]],box.checked); controls(state); changed('selection'); };
      text.append(title,sub); label.append(box); label.insertAdjacentHTML('beforeend',checkboxMark); label.append(text); line.append(label); content.append(line);
      state.boxes.push([box,row]);
    }
    rows.replaceChildren(content);
    controls(state);
  }
  function close(restore = false) {
    if (!current) return false;
    const state = current; current = undefined;
    state.controller.abort(); panel.hidden = true; rows.replaceChildren(); form.hidden=true;
    state.origin.setAttribute('aria-expanded','false');
    changed('close');
    if (restore) state.origin.focus();
    return true;
  }
  async function open(kind, origin, query = '') {
    if (!Object.hasOwn(directoryTitles,kind)) return;
    close();
    const state = current = { origin, kind, controller:new AbortController(), rows:[], expanded:new Set(),
      selection:new Map(), groups:new Set(), explicitRoots:new Set(), requestedRemovals:[], rootByKey:new Map(), toggles:new Map(), status:'正在读取目录…' };
    filter.value=query; name.value=''; heading.textContent=directoryTitles[kind]; origin.setAttribute('aria-expanded','true');
    panel.hidden=false; paint(state); changed('open'); rows.scrollTop=0; q('[data-close]').focus();
    try {
      state.rows=await load(kind,state.controller.signal);
      if (current!==state) return;
      state.rootByKey = new Map(state.rows.map(row => [row.key,row]));
      state.status=state.rows.length ? '' : '没有可显示的目录';
      paint(state); changed('data');
    } catch (error) {
      if (current!==state) return;
      state.status='目录读取失败'; controls(state); failed(error,state.status);
    }
  }
  async function run(action, label, argument) {
    const state = current;
    if (!state || !state.selection.size || busy) return;
    busy=true; controls(state);
    try {
      await action([...state.selection.values()],argument,state.controller.signal);
      if (current===state) form.hidden=true;
    } catch (error) {
      if (current===state) failed(error,label);
    } finally {
      busy=false; if (current) controls(current);
    }
  }
  q('[data-close]').onclick=q('[data-fold]').onclick=() => close(true);
  filter.oninput=() => { if (current) { rows.scrollTop=0; paint(current); changed('filter',filter.value); } };
  all.onchange=() => { if (current) { assignRows(current,current.entries,all.checked); controls(current); changed('selection'); } };
  clearButton.onclick=() => {
    if (!current || busy) return;
    current.selection.clear(); current.groups.clear(); current.explicitRoots.clear(); controls(current); changed('selection');
  };
  playButton.onclick=() => void run(play,'播放所选歌曲失败');
  removeButton.onclick = async () => {
    const state = current;
    if (!state || busy || !removalAvailable) return;
    const paths = selectedRoots(state);
    if (!paths.length) return;
    state.requestedRemovals = paths;
    busy = true; controls(state);
    try { await remove(paths); }
    catch (error) {
      state.requestedRemovals = [];
      if (current === state) failed(error,'无法从音乐库移除目录');
    } finally { busy = false; if (current) controls(current); }
  };
  createButton.onclick=() => { form.hidden=false; name.focus(); };
  q('[data-cancel]').onclick=() => { form.hidden=true; createButton.focus(); };
  const submitCreate = () => {
    if (!form.hidden && name.value.trim()) void run(create,'新建歌单失败',name.value.trim());
  };
  confirmCreate.onclick = submitCreate;
  name.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submitCreate();
  };
  return {
    open, close,
    setRemovalAvailable(value) {
      removalAvailable = value;
      if (current) controls(current);
    },
    get waitingForRemoval() { return Boolean(current?.requestedRemovals.length); },
    refreshRemoved(directories) {
      const state = current;
      if (state?.requestedRemovals.some(path => !directories.includes(path))) void open(state.kind,state.origin,filter.value);
    },
    get active() { return Boolean(current); },
    selected(card) { return current && isSelected(current,current.rootByKey.get(directoryCardKey(card))); },
    matches(card) {
      if (!current || !filter.value.trim() || current.status) return null;
      const row = current.rootByKey.get(directoryCardKey(card));
      if (!row) return null;
      const match = item => current.matches.has(item.key) || [...item.children.values()].some(match);
      return match(row);
    },
    toggle(card) {
      if (!current) return false;
      const row = current.rootByKey.get(directoryCardKey(card));
      if (!busy && row?.tracks.size) {
        assignRows(current,[[row]],!isSelected(current,row));
        controls(current); changed('selection');
      }
      return true;
    },
  };
}
