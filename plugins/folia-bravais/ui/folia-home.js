// DOM adaptation of Folia's BravaisSeamHome, BravaisSeamHomeTools and BravaisSeamHomeRow (AGPL-3.0).
const glyph = {
  directory:'<path d="M3 3v15a2 2 0 0 0 2 2h3M3 10h5"/><path d="M22 11V6a1 1 0 0 0-1-1h-5l-2-2H9a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1ZM22 21v-5a1 1 0 0 0-1-1h-5l-2-2H9a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1Z"/>',
  'import-folder':'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.7 1l.8 1.1a2 2 0 0 0 1.6.9h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2Z"/><path d="M12 10v6m-3-3h6"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.74V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.74V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  queue:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
  more:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
};
function draw(node, name) {
  const wrapper = document.createElement('template');
  wrapper.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+glyph[name]+'</svg>';
  node.querySelector('svg')?.remove();
  node.prepend(wrapper.content);
}
function button(name, label) {
  const target = document.createElement('button');
  target.type = 'button'; target.className = 'bravais-seam-icon';
  target.dataset.bravaisSeamAction = name;
  target.title = label; target.setAttribute('aria-label', label);
  draw(target, name);
  return target;
}
export function mountFoliaHome({ onLattice, onSource, onDirectory, onImportFolder } = {}) {
  const byId = id => document.getElementById(id);
  const seam = byId('seam-content'), tools = byId('tools'), routes = byId('routes');
  const monoSource = byId('folia-source-name'), localSource = byId('folia-source-local');
  const search = byId('search-button'), settings = byId('look'), refresh = byId('refresh');
  if (!seam || !tools || !routes || !search || !settings || !refresh) return {sync(){},setImportAvailable(){},dispose(){}};
  if (monoSource) monoSource.onclick = () => onSource?.('mono');
  if (localSource) localSource.onclick = () => onSource?.('local');
  const all = tools.querySelector('[data-page="all"]');
  const favorites = tools.querySelector('[data-page="favorites"]');
  const playlistSection = routes.querySelector('[data-page="playlists"]');
  const localSections = [...routes.querySelectorAll('button')].filter(item => item !== playlistSection);
  const latest = tools.querySelector('[data-page="latest"]');
  const recent = tools.querySelector('[data-page="recent"]');
  const head = document.createElement('div'); head.className = 'folia-home-head';
  head.append(seam.querySelector('header'), byId('spine'));
  const middle = document.createElement('div'); middle.className = 'folia-home-middle';
  routes.setAttribute('aria-orientation', 'vertical');
  const sectionSlot = document.createElement('div'); sectionSlot.className = 'folia-home-section-slot';
  sectionSlot.append(routes);
  const jumps = document.createElement('div'); jumps.className = 'folia-home-jumps';
  if (all) jumps.append(all);
  if (favorites) jumps.append(favorites);
  middle.append(sectionSlot,jumps);
  const navigation = document.createElement('div'); navigation.className = 'folia-home-nav';
  const navBody = document.createElement('div'); navBody.className = 'folia-home-nav-body';
  navBody.append(head,middle); navigation.append(navBody);
  const directory = button('directory','打开目录');
  directory.hidden = true;
  directory.setAttribute('aria-controls','folia-home-directory');
  directory.setAttribute('aria-expanded','false');
  directory.onclick = () => onDirectory?.(directory);
  const libraryTools = document.createElement('div'); libraryTools.className = 'folia-home-library-tools';
  const importFolder = button('import-folder','导入文件夹');
  importFolder.hidden = true;
  let importAvailable = false, importPending = false;
  importFolder.onclick = async () => {
    if (!importAvailable || importPending || importFolder.hidden) return;
    importPending = true; importFolder.disabled = true;
    try { await onImportFolder?.(); } finally { importPending = false; importFolder.disabled = false; }
  };
  libraryTools.append(directory, importFolder);
  const showsLibraryTools = () => ['home','albums','artists'].includes(seam.dataset.foliaHomeKind);
  const popup = document.createElement('div');
  popup.className = 'folia-home-menu bravais-seam-menu is-home';
  popup.setAttribute('role','menu'); popup.setAttribute('aria-label','更多曲库操作'); popup.hidden = true;
  for (const [node,label] of [[refresh,'刷新曲库'],[latest,'最近添加'],[recent,'最近播放']]) {
    if (!node) continue;
    node.type = 'button'; node.setAttribute('role','menuitem');
    const caption = document.createElement('span'); caption.textContent = label;
    node.append(caption); popup.append(node);
  }
  const more = button('more','更多曲库操作');
  more.setAttribute('aria-haspopup','menu'); more.setAttribute('aria-expanded','false');
  for (const [node, action] of [[search,'search'], [settings,'settings']]) {
    node.classList.add('bravais-seam-icon'); node.dataset.bravaisSeamAction = action; draw(node,action);
  }
  const queue = onLattice ? button('queue','打开 Lattice 封面墙') : null;
  if (queue) queue.onclick = () => onLattice(queue);
  const dock = document.createElement('div'); dock.className = 'folia-home-dock bravais-seam-dock';
  tools.replaceChildren(search, settings, ...(queue ? [queue] : []), more);
  dock.append(popup, tools);
  seam.replaceChildren(navigation, libraryTools, dock); seam.classList.add('is-folia-home-adapter');
  function setOpen(open) {
    popup.hidden = !open; more.setAttribute('aria-expanded', String(open));
    more.classList.toggle('is-pressed', open);
  }
  more.onclick = () => setOpen(popup.hidden);
  const pointer = event => { if (!dock.contains(event.target)) setOpen(false); };
  const menuClick = event => { if (event.target.closest('[role="menuitem"]')) setOpen(false); };
  const key = event => {
    if (popup.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); more.focus(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const options = [...popup.querySelectorAll('[role="menuitem"]')], direction = event.key === 'ArrowDown' ? 1 : -1;
      if (options.length) {
        event.preventDefault();
        const current = options.indexOf(document.activeElement);
        options[(current === -1 ? direction > 0 ? 0 : options.length - 1 : current + direction + options.length) % options.length].focus();
      }
    }
  };
  document.addEventListener('pointerdown',pointer,true);
  dock.addEventListener('keydown',key); popup.addEventListener('click',menuClick);
  return {
    sync(kind) {
      setOpen(false); seam.dataset.foliaHomeKind = kind;
      const songs = kind === 'playlists';
      for (const [button, active] of [[monoSource,songs],[localSource,!songs]]) {
        button?.classList.toggle('is-active', active);
        button?.setAttribute('aria-pressed', String(active));
      }
      if (playlistSection) playlistSection.hidden = !songs;
      for (const item of localSections) item.hidden = songs;
      libraryTools.hidden = !showsLibraryTools();
      directory.hidden = !showsLibraryTools();
      importFolder.hidden = !showsLibraryTools() || !importAvailable;
      if (all) all.hidden = songs;
      if (favorites) favorites.hidden = !songs;
    },
    setImportAvailable(value) {
      importAvailable = Boolean(value && onImportFolder);
      importFolder.hidden = !showsLibraryTools() || !importAvailable;
    },
    dispose() { document.removeEventListener('pointerdown',pointer,true); dock.removeEventListener('keydown',key); popup.removeEventListener('click',menuClick); },
  };
}