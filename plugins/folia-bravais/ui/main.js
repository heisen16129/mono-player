import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { createRemoteServices } from '../../../src/plugins/remote-client/services';
import { views, collectionCards, filterCards, requestForPage, trackCard, queueTrack } from './model.js';

const $ = id => document.getElementById(id);
import { resolveAlbumComposition } from './upstream/library/suites/bravais/bravaisPosterComposition.ts';
import { createBravaisCamera, nearestSongSlot, posterWindow } from './wall-camera.js';
import { createWallReflow } from './wall-reflow.js';
import { mountSongLocator, revealCover } from './focus-camera.js';
import { createWallWave } from './wall-wave.js';
import { createAlbumWall, createAlbumCoverFlight } from './album-wall.js';
import { createSongActions } from './song-actions.js';
import { connectMonoSettings } from './mono-settings.js';
import { mountLattice } from './lattice.js';
import { mountFoliaHome } from './folia-home.js';
import { createTransportQueue } from './transport-queue.js';
import { mountFoliaTransport } from './folia-transport.js';
import { mountArtistPoster, localArtistCards, titleWords } from './artist-poster.js';
import { mountCollectionList, folderTreeRows } from './collection-list.js';
import { playSeamFlipOut,playSeamFlipIn,clearSeamFlipPhase } from './upstream/library/suites/bravais/bravaisSeamMotion.ts';
const scene = $('scene'), scroll = $('wall-scroll'), filter = $('filter'), status = $('status');
const worlds = { left: $('wall-left'), right: $('wall-right') };
const camera = createBravaisCamera(scroll, direct => { if (!direct) schedule(); else { cancelAnimationFrame(frame); render(); } });
const all = kind => ({ kind, title: views[kind] });
let selected = all('home'), history = [], cards = [], visibleCards = [], renderEpoch = 0, frame = 0, loadEpoch = 0;
let shellPlaylistAvailable = false;
let client, library, player, queue, artwork, albumBusy = false, stopped = false, loading = true;
let focused = null, focusChangeAt = null, pageCall, artworkPending = 0;
const albumWall = createAlbumWall(), coverFlight = createAlbumCoverFlight();
const reflow = createWallReflow((tile, box) => albumWall.reflow(tile, box));
let centerFocus = false;
function focusPoster(key, centered = false) {
  if (focused === key && !centered) return;
  centerFocus = centered;
  focused = key;
  focusChangeAt = performance.now();
  cancelAnimationFrame(frame);
  render();
}
const retirements = [];
const handles = [], links = [], nodes = new Map();
const wallWave = createWallWave(() => [...nodes.values()].map(view => view.tile), scroll);
let navigationEpoch = 0, navigationPending = false, shellPlaybackAvailable = false;
const leases = new Map(), wantedCovers = new Map(), coversInFlight = new Set();
let playback = { currentPath: null, isPlaying: false, position: 0, duration: 0 }, clockAt = 0, clock, trackCommandPending = false;
let libraryDirty = false, reloadTimer, homeIndex;
const homeTabs = new Set(['home','albums','artists']);
const artKey = card => card.artwork ? JSON.stringify([card.artId, card.artwork, card.coverVersion]) : '';
const isDetail = page => ['folder', 'album', 'artist', 'all'].includes(page.kind);
let seamFlip;
const shownRail = () => ['all-songs-list-panel','all-songs-panel','all-songs-spine','album-poster','artist-poster','seam-content'].map($).find(panel=>!panel.hidden);
function cancelRailFlip() {
  if (!seamFlip) return;
  const {panel,animation}=seamFlip;
  seamFlip=null;
  animation?.cancel(); clearSeamFlipPhase(panel);
}
function beginRailFlip() {
  cancelRailFlip();
  const panel=shownRail();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const job={panel,reduced, animation: panel && playSeamFlipOut(panel,'y',reduced)};
  seamFlip=job; return job;
}
async function commitRail(job, commit) {
  const result=job.animation && await job.animation.finished.catch(()=>null);
  if (job!==seamFlip || stopped || (job.animation && !result)) return false;
  cancelRailFlip();
  const committed=commit();
  const panel=shownRail();
  if(panel) {
    const entering={panel,animation:playSeamFlipIn(panel,'y',job.reduced)};
    seamFlip=entering;
    entering.animation.finished.then(()=>{if(seamFlip===entering)cancelRailFlip();},()=>{});
  }
  return committed;
}
const flipRail = commit => commitRail(beginRailFlip(),commit);
let homeRailHidden=false, railFocusTarget;
let collectionFolded = false, startSlot = null, posterFilter = false, folderRows = [], folderRowsSource;
const fullRail = page => page.kind === "all" || page.kind === "folder" || (posterFilter && isPoster(page));
const isPoster = page => page.kind === "album" || page.kind === "artist";
const say = (message = '') => { status.textContent = message; };
const report = error => {
  if (error?.code === 'PERMISSION_DENIED') {
    say('曲库权限未获授权。请在插件详情里检查权限后重新打开。');
  } else say(error?.message || '暂时无法连接 Mono');
};
const format = value => { const n = Math.floor(Math.max(0, Number(value) || 0)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
async function openNativeLyrics() {
  if (!client || !shellPlaybackAvailable || stopped || !playbackPath(playback.currentPath)) return;
  try { await client.request('page.playback.open', {}); }
  catch (error) { if (!stopped) report(error); }
}
const transport = mountFoliaTransport($('transport'), { report });
const paintLocator = mountSongLocator($('bravais-locate'), locateBravais);
function locateBravais() {
  if (stopped || navigationPending) return;
  const path = playbackPath(playback.currentPath);
  const here = card => card.kind === 'track' && playbackPath(card.raw?.path) === path;
  if (!path || !cards.some(here)) { say('当前歌曲不在这面封面墙上'); return; }
  if (filter.value.trim() && !visibleCards.some(here)) {
    filter.value = '';
    $('all-songs-filter').value = '';
    refreshFilter(false);
  }
  const rank = visibleCards.findIndex(here);
  const slot = nearestSongSlot(currentWallPlan(), visibleCards.length, rank, startSlot);
  if (slot) { say(); focusPoster(slot.key, true); }
  else say('当前歌曲不在这面封面墙上');
}
const lattice = mountLattice({ onArtwork: planArtwork, onPlay: (index, card) => {
  if (transportQueue.can('playQueueIndex')) void queue.call('playQueueIndex', { index }).catch(report);
  else void playCard(card);
}, onToggle: () => $('pause').click(), onSeek: seconds => command('seek', {seconds}),
  openPlayer: openNativeLyrics,
  canOpenPlayer: () => shellPlaybackAvailable, onLook: () => $('floating-look').click(),
  favoriteAction: card => songActions.favoriteAction(card), playlistAction: (card, button) => songActions.playlistAction(card, button),
  loadLyrics: readLatticeLyrics, isCurrent: card => Boolean(playbackPath(playback.currentPath) && playbackPath(playback.currentPath) === playbackPath(card?.raw?.path)) });
const transportQueue = createTransportQueue({ report, changed: snapshot => { songActions.acceptQueue(snapshot); lattice.update(snapshot); } });
let activeMetadata = null, activeMetadataPath = null, activeMetadataEpoch = 0;
let monoSettings;
const foliaHome = mountFoliaHome({ onLattice: button => lattice.open(button) });
const artistPoster = mountArtistPoster($('artist-poster'), {
  back: () => $('back').click(), filter: () => openPosterFilter(),
  play: () => collectionAction(true), enqueue: () => collectionAction(false), playSong: playCard,
});
let listHovered = null;
const collectionList = mountCollectionList($('all-songs-list-panel'), $('all-songs-list-entries'), {
  onTrack: playCard, onFolder: folder => open(folder), onHover(track) {
    listHovered = track;
    for (const { tile, card } of nodes.values()) tile.classList.toggle('is-list-highlighted', Boolean(track && card.id === track.id));
  }, isCurrent: card => trackPlayback(card).current,
});
const songActions = createSongActions({
  open, playCard, trackPlayback, format, report, changed: syncAllSongActions,
  canEnterPlayback: () => shellPlaybackAvailable,
  enterPlayback: openNativeLyrics,
  openNativePlaylist: trackId => client.request('page.playlist.open', { trackId }),
  canOpenNativePlaylist: () => shellPlaylistAvailable,
});
function syncAllSongActions() {
  for (const { tile, card } of nodes.values()) if (card.kind === 'track') songActions.sync(tile, card);
  collectionList.paint();
  updateTransport();
}
function closeLease(lease) { if (lease?.id) retirements.push(lease.id); }
function applyCover(tile, url) {
  const img = tile.querySelector('img');
  if (img && url && img.getAttribute('src') !== url) img.src = url;
}
function planArtwork() {
  wantedCovers.clear();
  const register = (tile, card) => {
    const key = artKey(card);
    if (!key || (!wantedCovers.has(key) && wantedCovers.size >= 48)) return;
    const group = wantedCovers.get(key) || { card, tiles: [] };
    group.tiles.push(tile); wantedCovers.set(key, group);
    applyCover(tile, leases.get(key)?.url);
  };
  if (lattice.visible) {
    for (const {tile, card} of lattice.artwork) register(tile, card);
  } else {
  if (selected.kind === 'album') register($('album-media'), selected);
  if (selected.kind === 'artist') {
    const portrait = selected.artwork ? selected : cards.find(card => card.artwork);
    if (portrait) for (const id of ['artist-backdrop','artist-portrait']) register($(id), portrait);
  }
  for (const { tile, card, visible } of nodes.values()) if (visible) register(tile, selected.kind === 'album' ? albumWall.artworkFor(card) : card);
  }
  for (const [key, lease] of leases) {
    if (!wantedCovers.has(key)) { leases.delete(key); closeLease(lease); }
  }
  fillArtwork();
}
function fillArtwork() {
  if (!artwork || stopped) return;
  // Both opens and closes share this budget. Leave the rest of the 16-slot port for navigation and playback.
  while (artworkPending < 4) {
    if (retirements.length) {
      artworkPending++;
      void artwork.call('close', { id: retirements.shift() }).catch(() => {}).finally(() => { artworkPending--; fillArtwork(); });
      continue;
    }
    const next = [...wantedCovers].find(([key]) => !leases.has(key) && !coversInFlight.has(key));
    if (!next) return;
    const [key, { card }] = next;
    coversInFlight.add(key); artworkPending++;
    const args = { artwork: card.artwork, original: false, ...(Number.isSafeInteger(card.artId) && card.artId > 0 ? { trackId: card.artId } : {}) };
    void artwork.call('open', args).catch(() => null).then(lease => {
      const current = wantedCovers.get(key);
      if (!current || stopped) { if (!stopped) closeLease(lease); return; }
      leases.set(key, lease);
      for (const tile of current.tiles) applyCover(tile, lease?.url);
    }).finally(() => { coversInFlight.delete(key); artworkPending--; fillArtwork(); });
  }
}
function playbackPath(path) {
  if (typeof path !== 'string' || !path) return null;
  if (/^[a-z]:[\\/]|^\\\\/i.test(path)) return path.replaceAll('\\', '/').toLowerCase();
  return path;
}
function trackPlayback(card) {
  const path = playbackPath(card.raw?.path);
  const current = card.kind === 'track' && path !== null && path === playbackPath(playback.currentPath);
  return { current, playing: current && playback.isPlaying };
}
function sameQueue(tracks, snapshot) {
  return Array.isArray(snapshot?.tracks) && tracks.length === snapshot.tracks.length &&
    tracks.every((track, i) => playbackPath(track.path) === playbackPath(snapshot.tracks[i]?.path));
}
async function playCard(card) {
  if (trackCommandPending || albumBusy || !player || stopped) return;
  trackCommandPending = true;
  try {
    const { current, playing } = trackPlayback(card);
    if (current) {
      await command(playing ? 'pause' : 'resume', playing ? { fade: false } : {});
      return;
    }
    const path = playbackPath(card.raw?.path);
    const tracks = visibleCards.map(queueTrack).filter(Boolean);
    const index = path ? tracks.findIndex(track => playbackPath(track.path) === path) : -1;
    if (index < 0) {
      await command('playTrackById', { trackId: card.id });
      return;
    }
    if (!transportQueue.can('startQueue')) {
      say('播放队列还没就绪，请稍后再试。');
      return;
    }
    const epoch = loadEpoch;
    const snapshot = await queue.call('readQueue', {});
    if (stopped || epoch !== loadEpoch) return;
    if (sameQueue(tracks, snapshot) && transportQueue.can('playQueueIndex')) {
      await queue.call('playQueueIndex', { index }, { timeoutMs: 30000 });
    } else {
      // Commit the selected song and its collection together in the native player.
      await queue.call('startQueue', {
        tracks, playbackMode: snapshot.playbackMode, requestedSource: tracks[index].path, startPosition: 0,
      }, { timeoutMs: 30000 });
      // The host supplies an invalidation event; also refresh if it has not reached this page yet.
      if (!stopped && !sameQueue(tracks, transportQueue.snapshot)) transportQueue.changed(null);
    }
  } catch (error) {
    if (!stopped) report(error);
  } finally { trackCommandPending = false; }
}
function makePoster(card, rank, key) {
  const tile = document.createElement(card.kind === 'track' ? 'div' : 'button');
  tile.className = 'poster lattice-poster bravais-tile-face' + (card.kind === 'track' ? '' : ' is-stack'); tile.type = 'button';
  tile.setAttribute('aria-label', card.kind === 'track' ? '展开 ' + card.title : '打开 ' + card.title);
  if (card.kind === 'track') { tile.tabIndex = 0; tile.setAttribute('role', 'button'); }
  const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
  img.onerror = () => img.removeAttribute('src');
  const label = document.createElement('span'); label.className = 'mark lattice-poster-badge';
  label.textContent = card.kind === 'track' ? String(rank + 1).padStart(2, '0')
    : (card.kind === 'album' ? '专辑' : card.kind === 'folder' ? '文件夹' : card.kind === 'artist' ? '艺人' : '歌曲') + (Number.isFinite(card.count) ? ' · ' + card.count : '');
  const copy = document.createElement('span'); copy.className = 'copy lattice-poster-copy';
  const name = document.createElement('strong'); name.textContent = card.title;
  const subtitle = document.createElement('small'); subtitle.textContent = card.subtitle || '本地';
  const tint = document.createElement('span'); tint.className = 'lattice-poster-tint';
  copy.append(name, subtitle); tile.append(img, tint, label, copy);
  const activate = () => {
    if (card.kind !== 'track') {
      void open(card.kind === 'all' ? all('all') : card, { source: tile, slot: key });
      return;
    }
    focusPoster(key);
  };
  tile.onclick = activate;
  if (card.kind === 'track') {
    songActions.attach(tile, card, copy, subtitle);
    tile.ondblclick = event => { if (event.target.closest?.('button')) return; void playCard(card); };
    tile.onkeydown = event => {
      if (event.target !== tile || ![' ', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Enter' && focused === key) void playCard(card);
      else activate();
    };
  }
  return tile;
}
function render() {
  frame = 0;
  if (stopped || scroll.clientWidth < 1 || scroll.clientHeight < 1) return;

  const plan = currentWallPlan();
  const current = playbackPath(playback.currentPath);
  const here = Boolean(current && cards.some(card => card.kind === 'track' && playbackPath(card.raw?.path) === current));
  paintLocator(Boolean(current && (isDetail(selected) || here)), here);
  const seam = $('seam');
  seam.style.transform = plan.seam; seam.style.width = plan.geometry.seam.width + 'px';
  seam.style.visibility = plan.geometry.seam.width > 27 ? 'visible' : 'hidden';
  seam.toggleAttribute('data-mono-seam-opening',plan.opening);
  if (plan.opening) seam.style.setProperty('--mono-seam-content-width',plan.targetWidth+'px');
  if (plan.opening) schedule();
  seam.style.setProperty('--mono-seam-bleed-top', plan.seamBleed.top + 'px');
  seam.style.setProperty('--mono-seam-bleed-bottom', plan.seamBleed.bottom + 'px');
  $('seam-content').style.opacity = String(plan.geometry.contentOpacity);
  $('seam-recenter').hidden = plan.geometry.seam.width > 38;
  $('seam-recenter').classList.toggle('is-right', plan.geometry.tab.side === 'right');
  if (railFocusTarget && !plan.opening) {
    const target = $(railFocusTarget);
    if (!target.hidden && (railFocusTarget === 'seam-recenter' || plan.geometry.seam.width > 38)) target.focus({preventScroll:true});
    railFocusTarget=undefined;
  }
  worlds.left.style.transform = plan.left; worlds.right.style.transform = plan.right;
  const changeAt = focusChangeAt;
  focusChangeAt = null;
  const required = new Set();
  let revealTarget;
  for (const cell of posterWindow(plan, visibleCards, focused, startSlot)) {
    const key = renderEpoch + ':' + cell.key + ':' + JSON.stringify([cell.card.kind, cell.card.key ?? cell.card.id, cell.card.artwork]);
    required.add(key);
    let view = nodes.get(key);
    const world = worlds[cell.side];
    let jumpedWorld = false;
    if (!view) {
      view = { tile: makePoster(cell.card, cell.rank, cell.key), card: cell.card, slot: cell.key };
      nodes.set(key, view);
      world.append(view.tile);
    } else if (view.tile.parentNode !== world) {
      world.append(view.tile);
      jumpedWorld = true;
    }
    const expanded = cell.key === focused;
    if (expanded && changeAt !== null) revealTarget = cell;
    view.tile.classList.toggle('is-expanded', expanded);
    view.tile.classList.toggle('is-list-highlighted', Boolean(listHovered && view.card.kind === 'track' && listHovered.id === view.card.id));
    if (view.card.kind === 'track') songActions.sync(view.tile, view.card, expanded);
    reflow.place(view, cell, changeAt, jumpedWorld);
    if (selected.kind === 'album') albumWall.decorate(view.tile, cell, view.drawn ?? cell);
    const offset = plan.geometry[cell.side];
    const y = cell.y * plan.view.scale + offset.y, x = cell.x * plan.view.scale + offset.x;
    view.visible = y < plan.view.height && x < plan.view.width
      && y + cell.height * plan.view.scale > 0 && x + cell.width * plan.view.scale > 0;
  }
  for (const [key, view] of nodes) if (!required.has(key)) { reflow.drop(view); view.tile.remove(); nodes.delete(key); }
  planArtwork();
  monoSettings?.setRailVisible(!$('seam-content').hidden && !homeRailHidden);
  if (revealTarget) revealCover(camera, plan, revealTarget, scroll, $('transport'), centerFocus);
}
function currentWallPlan() {
  return camera.frame(isDetail(selected), $('tilt').checked, isPoster(selected) && !posterFilter,
    filter.value.trim() ? { count: visibleCards.length, capacity: cards.length } : null,
    fullRail(selected) ? (collectionFolded ? 'spine' : 'full') : null, (homeRailHidden || scene.hasAttribute('data-lattice-seam-closed')) && !isDetail(selected));
}
function schedule() { if (!frame && !stopped) frame = requestAnimationFrame(render); }
scene.addEventListener('mono:lattice-seam', schedule);
function refreshFilter(reset = true, pose) {
  focusChangeAt = null;
  const previousCards = visibleCards;
  if (reset) reflow.dispose();
  visibleCards = selected.kind === "artist" && filter.value.trim()
    ? [...cards.filter(card => card.kind === "track"), ...filterCards(cards.filter(card => card.kind === "album"), filter.value)]
    : filterCards(cards, filter.value);
  if (reset) {
    focused = null;
    if (pose) camera.restore(pose);
    else camera.recenter(true, isPoster(selected));
  }
  if (selected.kind === 'album') albumWall.setTracks(cards, selected);
  if (!reset && focused && (previousCards.length !== visibleCards.length || previousCards.some((card,i) => card !== visibleCards[i]))) {
    focused = null;
    reflow.dispose();
  }
  updateAlbum();
  if (reset) renderEpoch++;
  cancelAnimationFrame(frame); render();
  $('count').textContent = loading ? '' : visibleCards.length + (selected.kind === 'home' ? ' 个入口' : selected.kind === 'albums' ? ' 张专辑' : selected.kind === 'artists' ? ' 位艺人' : ' 首');
  if (!loading) say(visibleCards.length ? '' : filter.value ? '没找到匹配结果' : '这里还没有歌曲');
}
function updateAlbum() {
  const album = selected.kind === 'album';
  scene.classList.toggle('album-mode', album && !posterFilter);
  const artist = selected.kind === "artist";
  scene.classList.toggle("artist-mode", artist && !posterFilter);
  $("artist-poster").hidden = !artist || posterFilter;
  if (artist) artistPoster.update(selected, cards, loading, Boolean(queue && visibleCards.some(card => card.raw?.path)));
  const fullCollection = fullRail(selected);
  const folder = selected.kind === 'folder';
  $('folder-tree').hidden = !folder;
  $('collection-crumb').textContent = $('collection-title').textContent = $('all-songs-expand').textContent = selected.title;
  $('all-songs-panel').setAttribute('aria-label', selected.title + '集合');
  $('all-songs-expand').setAttribute('aria-label', '展开' + selected.title + '信息条');
  $('seam-content').hidden = album || artist || fullCollection;
  if (folderRowsSource !== cards) {
    folderRowsSource = cards;
    folderRows = folder ? folderTreeRows(selected, cards) : [];
  }
  collectionList.update(visibleCards, folderRows);
  $('album-poster').hidden = !album || posterFilter;
  $('poster-filter-close').hidden = !posterFilter;
  $('all-songs-panel').hidden = !fullCollection || collectionFolded;
  $('all-songs-spine').hidden = !fullCollection || !collectionFolded;
  $('all-songs-total').textContent = loading ? '正在读取曲库…' : cards.filter(card => card.kind === 'track').length + ' 首';
  const matches = $('all-songs-matches');
  matches.hidden = !filter.value.trim();
  matches.textContent = artist ? visibleCards.filter(card => card.kind === 'album').length + ' 张专辑' : visibleCards.length + ' 首';
  $('all-songs-panel').querySelector('.bravais-seam-filter-field').classList.toggle('has-query', !matches.hidden);
  for (const id of ['all-songs-play','all-songs-shuffle','all-songs-enqueue']) $(id).disabled = !queue || !visibleCards.some(card => card.raw?.path);
  $('all-songs-list').disabled = !visibleCards.length;
  if (!album) return;
  const title = $('album-title'), albumArtist = cards.find(card => card.subtitle)?.subtitle;
  if (title.textContent !== selected.title) {
    const words = titleWords(selected.title);
    title.replaceChildren(...words.map(({text,hero}, index) => {
      const word = document.createElement('span'); word.className = 'bravais-album-word' + (hero ? ' is-hero' : '');
      word.textContent = word.dataset.text = text;
      if (!text.trim()) word.dataset.space = '';
      word.style.setProperty('--bravais-album-word-index', index);
      return word;
    }));
    const cover = $('album-media').querySelector('img'); cover.removeAttribute('src');
    $('album-ghost').textContent = Array.from(words.find(word => word.hero)?.text ?? selected.title).at(-1) || '';
    $('album-scrap').textContent = selected.title;
    const poster = $('album-poster');
    const plan = resolveAlbumComposition(selected.key);
    $('album-ghost').dataset.side = plan.ghostSide;
    const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
    const columns = text => [...text].reduce((sum,ch)=>sum+(wide.test(ch)?1.02:.62),0);
    poster.style.setProperty('--bravais-album-title-columns', String(Math.max(2, columns(selected.title)/3, ...selected.title.split(/\s+/).filter(word=>!wide.test(word)).map(columns))));
    poster.style.setProperty('--bravais-album-hero-x',plan.hero.x+'em');
    poster.style.setProperty('--bravais-album-hero-y',plan.hero.y+'em');
    poster.style.setProperty('--bravais-album-hero-deg',plan.hero.deg+'deg');
    poster.style.setProperty('--bravais-album-divider-left', plan.divider.left + 'cqh');
    poster.style.setProperty('--bravais-album-divider-right', plan.divider.right + 'cqh');
    poster.style.setProperty('--bravais-album-cover-deg', plan.coverDeg + 'deg');
    poster.style.setProperty('--bravais-album-tape-x', plan.tape.x + '%');
    poster.style.setProperty('--bravais-album-tape-deg', plan.tape.deg + 'deg');
    poster.style.setProperty('--bravais-album-underline', plan.underline + '%');
  }
  $('album-artist').textContent = albumArtist || '';
  $('album-count').textContent = `${cards.length || selected.count || 0} 首`;
  $('album-play').disabled = $('album-enqueue').disabled = !queue || !visibleCards.some(card => card.raw?.path);
}
async function collectionAction(play, shuffle = false) {
  const tracks = visibleCards.map(queueTrack).filter(Boolean);
  if (!queue || !tracks.length || albumBusy || trackCommandPending) return;
  const epoch = loadEpoch;
  albumBusy = true;
  try {
    if (play) {
      const mode = shuffle ? 'shuffle' : (await queue.call('readQueue', {})).playbackMode;
      const starting = shuffle ? tracks[Math.floor(Math.random() * tracks.length)] : tracks[0];
      if (!stopped && epoch === loadEpoch) await queue.call('startQueue', {
        tracks, playbackMode: mode, requestedSource: starting.path, startPosition: 0,
      }, { timeoutMs: 30000 });
    } else {
      for (const track of tracks) {
        if (stopped || epoch !== loadEpoch) break;
        await queue.call('append', { track });
      }
      if (!stopped && epoch === loadEpoch) say('已加入播放队列');
    }
  } catch (error) { if (!stopped && epoch === loadEpoch) report(error); }
  finally { albumBusy = false; }
}
function markHomeTab(kind) {
  foliaHome.sync(kind);
  document.querySelectorAll('#seam [data-page]').forEach(button => button.setAttribute('aria-current', String(button.dataset.page === kind)));
}
function updateNavigation() {
  markHomeTab(selected.kind);
  scene.classList.toggle('detail', isDetail(selected));
  $('title').textContent = homeTabs.has(selected.kind) ? views.home : selected.title || views[selected.kind];
  $('eyebrow').textContent = isDetail(selected) ? '曲库' : 'Folia';
  $('back').hidden = !history.length;
}
async function loadPage({ reset = true, pose, reuseHomeIndex = false } = {}) {
  if (!library) return;
  const page = selected, epoch = ++loadEpoch, request = requestForPage(page);
  loading = true;
  pageCall?.abort(); pageCall = new AbortController();
  const options = { signal: pageCall.signal };
  $('album-retry').hidden = true;
  const cached = reuseHomeIndex && homeIndex?.[page.kind];
  if (reset && !cached) { cards = []; refreshFilter(true, pose); say('正在读取曲库…'); }
  try {
    let next;
    if (cached) next = cached;
    else if (request) {
      let tracks;
      try { tracks = await library.call(...request, options); }
      catch (error) {
        if (stopped || epoch !== loadEpoch || page.kind !== 'album' || error?.code === 'PERMISSION_DENIED') throw error;
        tracks = (await library.call('list', {}, options)).filter(track => track.album?.trim() === page.key.trim());
      }
      next = tracks.map(trackCard);
      if (page.kind === "artist") next = localArtistCards(next);
    }
    else {
      const directories = await library.call('directories', {}, options).catch(error => {
        if (error?.code === 'PERMISSION_DENIED') return [];
        throw error;
      });
      if (stopped || epoch !== loadEpoch) return;
      const stats = await library.call('statistics', { directories, query: '', unknownArtist: '未知歌手' }, options);
      const index = collectionCards(stats);
      if (!stopped && epoch === loadEpoch && !libraryDirty) homeIndex = index;
      next = index[page.kind];
    }
    if (stopped || epoch !== loadEpoch) return;
    cards = next ?? []; loading = false; refreshFilter(reset, pose);
  } catch (error) {
    if (!stopped && epoch === loadEpoch) { loading = false; $('album-retry').hidden = page.kind !== 'album'; report(error); }
  } finally {
    if (!stopped && epoch === loadEpoch && libraryDirty) { libraryDirty = false; queueRefresh(); }
  }
}
function queueRefresh() {
  if (loading || navigationPending) { libraryDirty = true; return; }
  clearTimeout(reloadTimer); reloadTimer = setTimeout(() => void loadPage({ reset: false }), 120);
}
const categories = new Set(Object.keys(views));
function findAlbumTile(key, slot) {
  const candidates = [...nodes.values()].filter(view => view.card.kind === 'album' && view.card.key === key);
  return (candidates.find(view => view.slot === slot) ?? candidates.find(view => view.visible))?.tile;
}
async function open(page, options = {}) {
  if (!library || (selected.kind === page.kind && selected.key === page.key)) return;
  const { back, source, slot } = options, from = selected, token = ++navigationEpoch;
  const targetSlot = slot ?? (page.kind === "all" ? nearestRailSlot() : null);
  const tabChange = !back && homeTabs.has(from.kind) && homeTabs.has(page.kind);
  const fromPose = camera.snapshot(), fromStart = startSlot, fromQuery = filter.value;
  const isCurrent = () => !stopped && token === navigationEpoch;
  const wave = from.kind !== 'album' && page.kind !== 'album' &&
    (categories.has(from.kind) || categories.has(page.kind) || Boolean(back || slot));
  navigationPending = true;
  clearTimeout(reloadTimer);
  ++loadEpoch; pageCall?.abort();
  if (page.kind === 'album' && source) coverFlight.capture(source, page.key, slot);
  else if (back && from.kind === 'album') coverFlight.leave($('album-media'), from.key);
  else coverFlight.dispose();
  const apply = async () => {
    if (!isCurrent()) return false;
    if (back) history.pop();
    else if (page.kind === 'home' && !tabChange) history = [];
    else if (!tabChange) history.push({ page: from, pose: fromPose, startSlot: fromStart, query: fromQuery, posterFilter });
    collectionList.close();
    selected = page; collectionFolded = false; homeRailHidden=false; railFocusTarget=undefined;
    startSlot = back ? back.startSlot : tabChange ? fromStart : targetSlot;
    posterFilter = Boolean(back?.posterFilter);
    filter.value = back?.query ?? ''; $('all-songs-filter').value = filter.value; $('finder').hidden = true;
    updateNavigation();
    const loaded = loadPage({ pose: back?.pose ?? (tabChange ? fromPose : undefined), reuseHomeIndex: homeTabs.has(page.kind) });
    if (page.kind === 'album' && source) coverFlight.enter($('album-media'), page.key, isCurrent);
    if (back && from.kind === 'album') coverFlight.restore(findAlbumTile, from.key, isCurrent);
    await loaded;
    if (isCurrent()) navigationPending = false;
    return isCurrent();
  };
  const flip = tabChange ? (cancelRailFlip(), markHomeTab(page.kind), null) : beginRailFlip();
  try {
    if (tabChange) await wallWave.run(apply, { fadeWhenReduced:true });
    else if (wave) await wallWave.run(() => commitRail(flip,apply));
    else { wallWave.cancel(); await commitRail(flip,apply); }
  } finally {
    if (isCurrent()) {
      navigationPending = false;
      if (libraryDirty && !loading) { libraryDirty = false; queueRefresh(); }
    }
  }
}
$('back').onclick = () => {
  const back = history.at(-1);
  if (back) void open(back.page, { back });
};
document.querySelectorAll('[data-page]').forEach(button => { button.onclick = () => void open(all(button.dataset.page)); });
$('search-button').onclick = () => { $('finder').hidden = !$('finder').hidden; if (!$('finder').hidden) filter.focus(); };
filter.oninput = () => { if (!navigationPending) wallWave.cancel(); refreshFilter(false); };
scroll.addEventListener('click', event => { if (!event.target.closest?.('.poster') && focused) focusPoster(null); });
$('home-seam-fold').onclick = event => {
  if (navigationPending) return;
  homeRailHidden=true;
  $('finder').hidden=true;
  if ('detail' in event && event.detail===0) railFocusTarget='seam-recenter';
  schedule();
};
$('seam-recenter').onclick = event => {
  if (homeRailHidden) {
    homeRailHidden=false;
    if ('detail' in event && event.detail===0) railFocusTarget='home-seam-fold';
  }
  camera.recenter(false, isPoster(selected)); schedule();
};
$('album-back').onclick = $('back').onclick;
function nearestRailSlot() {
  const seam = $('seam').getBoundingClientRect(), field = scroll.getBoundingClientRect();
  let best, distance = Infinity;
  for (const {tile,slot,visible} of nodes.values()) {
    if (!visible) continue;
    const bounds = tile.getBoundingClientRect();
    const score = Math.hypot((bounds.left+bounds.right)/2 - seam.right, (bounds.top+bounds.bottom)/2 - field.top - field.height*.38);
    if (score < distance) { distance = score; best = slot; }
  }
  return best ?? null;
}
function openPosterFilter() {
  if (navigationPending || posterFilter) return;
  void flipRail(() => {
    posterFilter = true; collectionFolded = false;
    updateAlbum(); render(); $('all-songs-filter').focus();
  });
}
function closePosterFilter() {
  if (navigationPending || !posterFilter) return;
  void flipRail(() => {
    posterFilter = false; collectionFolded = false; collectionList.close();
    filter.value = $('all-songs-filter').value = '';
    camera.recenter(false, true); refreshFilter(false);
    (selected.kind === 'album' ? $('album-filter') : $('artist-poster').querySelector('.bravais-poster-filter')).focus();
  });
}
$('album-filter').onclick = openPosterFilter;
$('poster-filter-close').onclick = closePosterFilter;
$('album-retry').onclick = () => void loadPage();
$('album-play').onclick = () => void collectionAction(true);
$('album-enqueue').onclick = () => void collectionAction(false);
$('all-songs-back').onclick = $('back').onclick;
$('all-songs-play').onclick = () => void collectionAction(true);
$('all-songs-shuffle').onclick = () => void collectionAction(true, true);
$('all-songs-enqueue').onclick = () => void collectionAction(false);
const collectionFilter = $('all-songs-filter');
collectionFilter.oninput = event => {
  if (event.isComposing) return;
  filter.value = collectionFilter.value;
  refreshFilter(false);
};
collectionFilter.addEventListener('compositionend', () => {
  if (filter.value !== collectionFilter.value) {
    filter.value = collectionFilter.value;
    refreshFilter(false);
  }
});
collectionFilter.onkeydown = event => {
  if (event.isComposing || event.key !== 'Escape') return;
  event.stopPropagation();
  if (collectionFilter.value) {
    collectionFilter.value = ''; filter.value = ''; refreshFilter(false);
  } else if (posterFilter) closePosterFilter();
  else scroll.focus();
};
function setCollectionFolded(folded) {
  if (navigationPending || folded===collectionFolded) return;
  void flipRail(() => {
    collectionList.close();
    collectionFolded = folded;
    updateAlbum(); render();
    $(folded ? 'all-songs-expand' : 'all-songs-fold').focus();
  });
}
$('all-songs-fold').onclick = () => setCollectionFolded(true);
$('all-songs-expand').onclick = () => setCollectionFolded(false);
$('all-songs-list').onclick = () => collectionList.open('tracks');
$('folder-tree').onclick = () => collectionList.open('folders');
const observer = new ResizeObserver(schedule); observer.observe(scroll);
const openBravaisSettings = () => { if (!$('settings').open) $('settings').showModal(); };
$('floating-look').onclick = openBravaisSettings;
$('look').onclick = () => monoSettings ? void monoSettings.open() : openBravaisSettings();
$('close-settings').onclick = () => $('settings').close();
$('light').onchange = () => { scene.dataset.light = $('light').value; };
const style = () => { scene.classList.toggle('edges', $('edges').checked); scene.classList.toggle('tilt', $('tilt').checked); schedule(); };
$('edges').onchange = $('tilt').onchange = style; style();
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && songActions.closeMenu(true)) { event.preventDefault(); return; }
  if (event.key === 'Escape' && collectionList.close()) { $(selected.kind === 'folder' ? 'folder-tree' : 'all-songs-list').focus(); }
  else if (event.key === 'Escape' && !$('finder').hidden) { $('finder').hidden = true; (selected.kind === 'album' ? $('album-filter') : $('search-button')).focus(); }
  else if (event.key === 'Escape' && focused) { focusPoster(null); }
});
function currentCard() {
  const path = playbackPath(playback.currentPath);
  if (!path) return null;
  return cards.find(card => card.kind === 'track' && playbackPath(card.raw?.path) === path)
    ?? (activeMetadata ? trackCard(activeMetadata) : null);
}
function updateTransport() {
  const card = currentCard(), path = playback.currentPath;
  const fallback = typeof path === 'string' ? path.split(/[\\/]/).at(-1)?.replace(/\.[a-z0-9]+$/i, '') : '';
  transport.update({ title: card?.title || fallback || '', isPlaying: playback.isPlaying,
    canPlay: Boolean(player && (path || playback.duration)), canPrevious: Boolean(queue), canNext: Boolean(queue),
    duration: playback.duration, previousTitle: "", nextTitle: "", ...transportQueue.neighbors(path) });
  const actions = [];
  if (transportQueue.can('setPlaybackMode')) {
    const mode = transportQueue.mode;
    const label = { shuffle: '随机播放', repeat: '循环播放', fixed: '单曲循环', once: '单次播放', order: '顺序播放' }[mode] || '切换播放模式';
    actions.push({ id: 'mode', label, icon: mode === 'shuffle' ? 'shuffle' : mode === 'fixed' ? 'repeatOne' : 'repeat',
      run: () => transportQueue.cycleMode(), slot: true });
  }
  if (transportQueue.can('readQueue')) {
    actions.push({ id: 'queue', label: '播放队列', icon: 'queue', run: () => transportQueue.open() });
  }
  const like = songActions.favoriteAction(card);
  if (like) actions.push({ id: 'favorite', label: like.selected ? '从喜欢中移除' : '添加到喜欢', icon: 'like', active: like.selected, run: like.run });
  const playlist = songActions.playlistAction(card, $('transport'));
  if (playlist) actions.push({ id: 'playlist', label: '收藏到歌单', icon: 'music', run: playlist });
  if (shellPlaybackAvailable && path) actions.push({ id: 'player', label: '打开 Mono 歌词播放页', icon: 'lyrics', slot: true, run: openNativeLyrics });
  actions.push({ id: 'settings', label: 'Bravais 设置', icon: 'settings', run: () => $('floating-look').click() });
  transport.setActions(actions);
}
function refreshActiveMetadata() {
  const path = playbackPath(playback.currentPath);
  if (path === activeMetadataPath) return;
  activeMetadataPath = path; activeMetadata = null;
  const epoch = ++activeMetadataEpoch;
  if (!path || !Object.hasOwn(player?.descriptor?.methods ?? {}, 'readCurrent')) return;
  void player.call('readCurrent', {}).then(value => {
    if (stopped || epoch !== activeMetadataEpoch || !value?.track) return;
    activeMetadata = { ...value.track, path: value.track.path || playback.currentPath };
    updateTransport();
  }).catch(() => {});
}
let localLyrics;
async function readLatticeLyrics(card) {
  if (!client || !card.raw?.path || stopped) return [];
  localLyrics ??= acquire('mono.local-lyrics-host-service', createRemoteServices(client)).catch(() => null);
  const service = await localLyrics;
  if (!service || stopped) return [];
  const { path, title, artist, lyrics } = card.raw;
  const bundle = lyrics?.lyrics?.length ? lyrics : await service.call('resolve', {
    track: { path, title: title || '', artist: Array.isArray(artist) ? artist : null },
  });
  const variant = bundle?.lyrics?.find(line => line.format === bundle.defaultFormat) ?? bundle?.lyrics?.[0];
  return variant?.content ? service.call('parseLyrics', {content: variant.content, format: variant.format}) : [];
}
function paintClock() {
  const duration = Number(playback.duration) || 0;
  const position = Math.min(duration || Infinity, (Number(playback.position) || 0) + (playback.isPlaying ? (performance.now() - clockAt) * (Number(playback.speed) || 1) / 1000 : 0));
  $('position').textContent = format(position);
  $('duration').textContent = format(duration);
  $('seek').max = String(duration || 1); $('seek').disabled = !duration || !player;
  if (document.activeElement !== $('seek')) $('seek').value = String(Math.min(duration, position));
  transport.paintProgress();
  lattice.paintClock({position, duration, playing: playback.isPlaying});
}
function updatePlayback(state) {
  const priorPath = playback.currentPath;
  playback = state || playback; clockAt = performance.now(); lattice.refresh();
  if (priorPath !== playback.currentPath) schedule();
  refreshActiveMetadata();
  syncAllSongActions();
  clearInterval(clock); if (playback.isPlaying) clock = setInterval(paintClock, 250); paintClock();
}
async function command(method, args = {}) {
  if (!player || stopped) return;
  try { await player.call(method, args); } catch (error) { if (!stopped) report(error); }
}
$('refresh').onclick = () => { homeIndex = null; void loadPage({ reset: false }); };
$('previous').onclick = () => void queue?.call('previous', {}).catch(report);
$('next').onclick = () => void queue?.call('next', {}).catch(report);
$('pause').onclick = () => void (playback.isPlaying ? command('pause', { fade: false }) : command('resume'));
$('seek').onchange = () => void command('seek', { seconds: Number($('seek').value) });
async function acquire(service, directory) {
  const handle = await directory.resolve(service);
  if (stopped) { await handle.close().catch(() => {}); throw Error('页面已关闭'); }
  handles.push(handle); return handle;
}
async function subscribe(handle, event, listener) {
  const link = await handle.subscribe(event, listener);
  if (stopped) { await link.close().catch(() => {}); return; }
  links.push(link);
}
window.addEventListener('pagehide', () => {
  stopped = true; lattice.dispose(); monoSettings?.dispose(); cancelRailFlip(); observer.disconnect(); camera.dispose(); foliaHome.dispose(); transport.dispose(); transportQueue.dispose(); songActions.dispose(); wallWave.cancel(); coverFlight.dispose(); reflow.dispose(); cancelAnimationFrame(frame); clearInterval(clock); clearTimeout(reloadTimer);
  pageCall?.abort();
  retirements.length = 0; leases.clear();
  for (const link of links) void link.close().catch(() => {});
  for (const handle of handles) void handle.close().catch(() => {});
  client?.close();
}, { once: true });
async function start() {
  updateNavigation(); paintClock();
  try {
    client = await connectPageHost();
    if (stopped) { client.close(); return; }
    monoSettings = connectMonoSettings($('look'), client, openBravaisSettings, report);
    schedule();
    const directory = createRemoteServices(client);
    library = await acquire('mono.library-host-service', directory);
    void subscribe(library, 'changed', () => { homeIndex = null; queueRefresh(); }).catch(() => {});
    void subscribe(library, 'recentChanged', () => { if (selected.kind === 'recent') queueRefresh(); }).catch(() => {});
    void client.request('page.playback.available', {}).then(available => {
      shellPlaybackAvailable = available === true; syncAllSongActions();
    }).catch(() => {});
    void acquire('mono.playback-queue-host-service', directory).then(handle => {
      queue = handle; songActions.setQueue(handle, { read: false }); transportQueue.setQueue(handle); updateAlbum(); updateTransport();
      void subscribe(handle, 'queue', value => transportQueue.changed(value)).catch(() => {});
    }).catch(() => {});
    void acquire('mono.favorite-host-service', directory).then(handle => {
      songActions.setFavorite(handle);
      void subscribe(handle, 'favoritesChanged', () => songActions.refreshFavorites()).catch(() => {});
    }).catch(() => {});
    void client.request('page.playlist.available', {}).catch(() => false).then(available => {
      if (stopped) return;
      shellPlaylistAvailable = available === true;
      if (shellPlaylistAvailable) syncAllSongActions();
      else void acquire('mono.playlist-host-service', directory).then(handle => songActions.setPlaylist(handle)).catch(() => {});
    });
    void acquire('mono.artwork-host-service', directory).then(handle => { artwork = handle; planArtwork(); }).catch(() => {});
    void acquire('mono.playback-host-service', directory).then(async handle => {
      player = handle;
      let seen = false;
      void subscribe(player, 'state', state => { seen = true; updatePlayback(state); }).catch(() => {});
      const state = await player.call('readState', {});
      if (!seen && !stopped) updatePlayback(state);
    }).catch(error => { if (!stopped) console.warn('Playback is unavailable', error); });
    await loadPage();
  } catch (error) { if (!stopped) report(error); }
}
void start();
