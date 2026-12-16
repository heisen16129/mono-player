// DOM adaptation of Folia's BravaisSeamHome, BravaisSeamHomeTools and BravaisSeamHomeRow (AGPL-3.0).
const glyph = {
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
export function mountFoliaHome({ onLattice } = {}) {
  const byId = id => document.getElementById(id);
  const seam = byId('seam-content'), tools = byId('tools'), routes = byId('routes');
  const search = byId('search-button'), settings = byId('look'), refresh = byId('refresh');
  if (!seam || !tools || !routes || !search || !settings || !refresh) return {sync(){},dispose(){}};
  const all = tools.querySelector('[data-page="all"]');
  const latest = tools.querySelector('[data-page="latest"]');
  const recent = tools.querySelector('[data-page="recent"]');
  const head = document.createElement('div'); head.className = 'folia-home-head';
  head.append(seam.querySelector('header'), byId('spine'));
  const middle = document.createElement('div'); middle.className = 'folia-home-middle';
  routes.setAttribute('aria-orientation', 'vertical');
  middle.append(routes);
  if (all) middle.append(all);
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
  seam.replaceChildren(head, middle, dock); seam.classList.add('is-folia-home-adapter');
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
    sync(kind) { setOpen(false); seam.dataset.foliaHomeKind = kind; },
    dispose() { document.removeEventListener('pointerdown',pointer,true); dock.removeEventListener('keydown',key); popup.removeEventListener('click',menuClick); },
  };
}