import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';

const $ = id => document.getElementById(id);
const wall = $('wall'), grid = $('grid'), query = $('query'), status = $('status'), toggle = $('toggle');
let client, total = 0, activeId = null, cols = 1, cell = 140, queued = false, requested = '', sequence = 0;
let searchTimer, covers = new Map(), artworkQueue = new Set(), artworkRunning = 0;
const tiles = new Map();
const call = (method, params) => client.request('library.page.' + method, params);
function tools(open, focus = false) {
  $('panel').hidden = !open; toggle.setAttribute('aria-expanded', String(open));
  if (open) $('panel').querySelector('button:not(:disabled)')?.focus();
  else if (focus) toggle.focus();
}
toggle.onclick = () => tools($('panel').hidden);
$('tools').addEventListener('keydown', event => { if (event.key === 'Escape') { tools(false, true); event.stopPropagation(); } });
wall.addEventListener('pointerdown', () => tools(false));
query.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void call('search', { query: query.value }).then(() => {
    wall.scrollTop = 0; clearCoverage(); render(true);
  }).catch(report), 110);
});
function report(error) { status.textContent = error?.message || '暂时无法读取歌曲'; }
$('playAll').onclick = () => { tools(false, true); void call('play', { id: null }).catch(report); };
$('locate').onclick = () => {
  tools(false, true);
  void call('locate', {}).then(index => {
    if (index !== null) wall.scrollTop = Math.max(0, Math.floor(index / cols) * (cell + 5) - (wall.clientHeight - cell) / 2);
  }).catch(report);
};
function updateArt(node, url) {
  node.querySelector('img')?.remove();
  if (!url) return;
  const image = document.createElement('img'); image.alt = ''; image.decoding = 'async'; image.src = url;
  node.prepend(image);
}
async function artwork() {
  if (artworkRunning >= 2 || !artworkQueue.size) return;
  const ids = [...artworkQueue].slice(0, 8);
  ids.forEach(id => artworkQueue.delete(id));
  artworkRunning++;
  try {
    for (const { id, url } of await call('covers', { ids })) {
      covers.set(id, url);
      if (covers.size > 160) covers.delete(covers.keys().next().value);
      const node = tiles.get(id);
      if (node) updateArt(node, url);
    }
  } catch { /* individual covers can be unavailable */ }
  finally { artworkRunning--; void artwork(); }
}
const visible = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    const id = Number(target.dataset.id);
    if (!covers.has(id)) artworkQueue.add(id);
  }
  void artwork();
}, { root: wall, rootMargin: '160px 0px' });
function createTile(track) {
  const tile = document.createElement('button');
  tile.type = 'button'; tile.className = 'tile'; tile.dataset.id = track.id;
  tile.innerHTML = '<span class="placeholder" aria-hidden="true">◉</span><span class="index"></span><span class="caption"><strong></strong><small></small></span><span class="play" aria-hidden="true">▶</span>';
  tile.onclick = () => void call('play', { id: track.id }).catch(report);
  if (covers.has(track.id)) updateArt(tile, covers.get(track.id));
  visible.observe(tile);
  return tile;
}
function updateTiles(tracks, offset, start, end) {
  $('before').style.height = start * (cell + 5) + 'px';
  $('after').style.height = Math.max(0, Math.ceil(total / cols) - end) * (cell + 5) + 'px';
  const wanted = new Set(tracks.map(track => track.id));
  for (const [id, node] of tiles) if (!wanted.has(id)) { visible.unobserve(node); node.remove(); tiles.delete(id); }
  artworkQueue = new Set([...artworkQueue].filter(id => wanted.has(id)));
  tracks.forEach((track, i) => {
    const node = tiles.get(track.id) || createTile(track);
    tiles.set(track.id, node);
    node.setAttribute('aria-label', '播放 ' + track.title); node.setAttribute('aria-current', String(track.id === activeId));
    node.querySelector('strong').textContent = track.title; node.querySelector('small').textContent = track.artist;
    node.querySelector('.index').textContent = String(offset + i + 1).padStart(2, '0');
    if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] || null);
  });
}
async function fetchWindow(force) {
  if (!client || !wall.clientWidth || !wall.clientHeight) return;
  cols = Math.max(1, Math.min(6, Math.floor((wall.clientWidth + 5) / 153)));
  cell = Math.min(224, Math.max(140, Math.round((wall.clientWidth - (cols - 1) * 5) / cols)));
  grid.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0,1fr))'; grid.style.gridAutoRows = cell + 'px';
  const stride = cell + 5, start = Math.max(0, Math.floor(wall.scrollTop / stride) - 2);
  const requestEnd = Math.ceil((wall.scrollTop + wall.clientHeight) / stride) + 2;
  const limit = Math.min(120, Math.max(cols, (requestEnd - start) * cols));
  const key = [cols, cell, start, limit].join(':');
  if (!force && requested === key) return;
  requested = key;
  const current = ++sequence;
  const data = await call('read', { offset: start * cols, count: limit });
  if (current !== sequence) return;
  total = data.count; activeId = data.activeId;
  status.textContent = total ? '' : '没有歌曲';
  if (document.activeElement !== query) query.value = data.query;
  $('playAll').disabled = !total; $('locate').disabled = activeId === null;
  if (total && !data.tracks.length && start) { wall.scrollTop = 0; render(true); return; }
  updateTiles(data.tracks, start * cols, start, start + Math.ceil(data.tracks.length / cols));
}
function clearCoverage() { requested = ''; covers.clear(); artworkQueue.clear(); }
let forceNext = false;
function render(force = false) {
  forceNext ||= force;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false; const refresh = forceNext; forceNext = false;
    void fetchWindow(refresh).catch(report);
  });
}
wall.addEventListener('scroll', () => render(), { passive: true });
new ResizeObserver(() => render()).observe(wall);
function theme(value) {
  if (value?.colorScheme) document.documentElement.style.colorScheme = value.colorScheme;
  for (const [key, color] of Object.entries(value?.colors || {})) document.documentElement.style.setProperty(key, color);
}
void connectPageHost().then(async connection => {
  client = connection;
  try { await fetchWindow(true); } catch (error) { client.close(); throw error; }
  void client.subscribe('page.theme.changed', theme).then(result => theme(result.initial)).catch(() => {});
  void client.subscribe('library.page.changed', () => render(true)).catch(() => {});
}).catch(report);
