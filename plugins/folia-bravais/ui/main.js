

import { imageDisplaySource, versionedImageSource } from '../../../src/mono-web/src/platform/resources.ts';
import { views, collectionCards, filterCards, requestForPage, sourceForPage, trackCard, queueTrack } from './model.js';
import { createPlaylistSource, isPlaylistPage, isSavedPage, playlistCards, tracksForPlaylist, tracksForFavorites } from './saved-collections.js';

const $ = id => document.getElementById(id);
import { resolveAlbumComposition } from './upstream/library/suites/bravais/bravaisPosterComposition.ts';
import { createBravaisCamera, nearestSongSlot, posterWindow } from './wall-camera.js';
import { createWallReflow } from './wall-reflow.js';
import { needsWallCull } from './wall-performance.js';
import { BRAVAIS_CULL_EDGE_MARGIN, BRAVAIS_OVERSCAN } from './upstream/library/suites/bravais/bravaisConstants.ts';
import { mountSongLocator, revealCover } from './focus-camera.js';
import { createWallWave } from './wall-wave.js';
import { createWallTransparency } from './wall-transparency.js';
import { createAlbumWall, createAlbumCoverFlight } from './album-wall.js';
import { albumPosterPalette, artistPosterPalette, artistPosterSamples, interleaveArtistColors, readAlbumPosterSample } from './album-poster-palette.js';
import { createSongActions } from './song-actions.js';
import { connectMonoSettings } from './mono-settings.js';
import { connectWallSettings, defaultWallSettings } from './wall-settings.js';
import { mountLattice } from './lattice.js';
import { mountFoliaHome } from './folia-home.js';
import { directoryRows, mountHomeDirectory } from './home-directory.js';
import { createTransportQueue } from './transport-queue.js';
import { createTransportVolume } from './transport-volume.js';
import { createSourceSearch } from './source-search.js';
import { formatTransportTime, mountFoliaTransport } from './folia-transport.js';
import { mountArtistPoster, localArtistCards, titleWords } from './artist-poster.js';
import { posterSafeArea } from './upstream/library/suites/bravais/bravaisFrame.ts';
import { mountCollectionList, folderTreeRows } from './collection-list.js';
import { paintWallSeamOrientation } from './wall-axis.js';
import { paintSeamMaterial, paintSeamCutout } from './wall-seam-material.js';
import { playSeamFlipOut,playSeamFlipIn,clearSeamFlipPhase } from './upstream/library/suites/bravais/bravaisSeamMotion.ts';
const scene = $('scene'), scroll = $('wall-scroll'), filter = $('filter'), status = $('status');
const managerEntry = document.createElement('button');
managerEntry.id = 'folia-manager-entry'; managerEntry.type = 'button'; managerEntry.hidden = true;
managerEntry.title = '插件管理'; managerEntry.setAttribute('aria-label','插件管理'); managerEntry.setAttribute('aria-haspopup','dialog');
managerEntry.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22v-5M9 7V2m6 5V2M7 7h10v4a5 5 0 0 1-10 0z"/></svg>';
document.body.append(managerEntry);
const worlds = { left: $('wall-left'), right: $('wall-right') };
const camera = createBravaisCamera(scroll, direct => { if (!direct) schedule(false); else { cancelAnimationFrame(frame); render(false); } });
const all = kind => ({ kind, title: views[kind] });
let selected = all('home'), history = [], cards = [], visibleCards = [], renderEpoch = 0, frame = 0, loadEpoch = 0;
let playlistService, playlistRequest;
let client, library, player, queue, artwork, notificationDirectory, favoritesService, notificationRequest, albumBusy = false, stopped = false, loading = true;
let focused = null, focusChangeAt = null, pageCall, artworkPending = 0;
const albumWall = createAlbumWall(), coverFlight = createAlbumCoverFlight();
const posterColorRequests = new Map();
const albumPaletteKeys = ['paper', 'ink', 'block', 'title', 'accent', 'extrude-1', 'extrude-2', 'extrude-3', 'extrude-4'];
const artistPaletteKeys = ['ground','ground-deep','edge','shape-fill','ghost','scrap','wall-tint','extrude-1','extrude-2','extrude-3','extrude-4'];
let posterIdentity, paintedArtist, artistSampleKeys = [], artistSampleValues = new Map();
let lastArtistSafeArea;
function showArtistPalette(palette) {
  const style = $('artist-poster').style;
  if (palette?.['wall-tint']) scene.style.setProperty('--mono-artist-wall-tint', palette['wall-tint']);
  else scene.style.removeProperty('--mono-artist-wall-tint');
  for (const key of artistPaletteKeys) {
    if (palette?.[key]) style.setProperty('--bravais-poster-' + key, palette[key]);
    else style.removeProperty('--bravais-poster-' + key);
  }
}
function showAlbumPalette(palette) {
  const style = $('album-poster').style;
  for (const key of albumPaletteKeys) {
    if (palette?.[key]) style.setProperty('--bravais-album-' + key, palette[key]);
    else style.removeProperty('--bravais-album-' + key);
  }
}
function updatePosterPalette(img, imageKey, kind) {
  if (stopped || selected.kind !== kind || !img.naturalWidth) return;
  const owner = selected;
  let request = posterColorRequests.get(imageKey);
  if (!request) {
    const pixels = readAlbumPosterSample(img);
    if (!pixels || !Object.hasOwn(artwork?.descriptor.methods ?? {}, 'palette')) return;
    request = artwork.call('palette', { pixels }).catch(() => null);
    if (posterColorRequests.size >= 64) posterColorRequests.delete(posterColorRequests.keys().next().value);
    posterColorRequests.set(imageKey, request);
  }
  void request.then(colors => {
    if (stopped || selected !== owner || paintedCovers.get(img)?.key !== imageKey) return;
    if (kind === 'artist') {
      if (!artistSampleKeys.includes(imageKey)) return;
      artistSampleValues.set(imageKey, colors);
      showArtistPalette(artistPosterPalette(interleaveArtistColors(artistSampleKeys.map(key => artistSampleValues.get(key)))));
    } else showAlbumPalette(albumPosterPalette(colors));
  });
}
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
const wallTransparency = createWallTransparency(worlds);
const wallWave = createWallWave(() => [...nodes.values()].map(view => view.tile), scroll);
let navigationEpoch = 0, navigationPending = false, shellLyricsAvailable = false;
const leases = new Map(), wantedCovers = new Map(), coversInFlight = new Set();
let playback = { currentPath: null, isPlaying: false, position: 0, duration: 0 }, clockAt = 0, clock, trackCommandPending = false;
let libraryDirty = false, reloadTimer, homeIndex;
let recentReloadPage, recentReveal;
const homeTabs = new Set(['home','albums','artists','playlists']);
const playlistSource = createPlaylistSource(() => notificationDirectory.resolve('mono.playlist-host-service'), queueRefresh);
const artKey = (card, source) => JSON.stringify([source, card.coverVersion]);
const COVER_TTL = 5000, MAX_COVERS = 56;
let coverExpiry, coverRetryTimer, artworkFrame = 0;
const directCoverFailures = new Set();
const coverFailures = new Map(), paintedCovers = new WeakMap(), observedTiles = new WeakMap();
const visibleArtwork = new IntersectionObserver(entries => {
  let changed = false;
  for (const entry of entries) {
    const view = observedTiles.get(entry.target);
    if (!view) continue;
    const visible = entry.intersectionRatio > 0;
    if (view.actualVisible !== visible) { view.actualVisible = visible; changed = true; }
  }
  if (changed && !stopped && !lattice.visible && !artworkFrame) {
    artworkFrame = requestAnimationFrame(() => { artworkFrame = 0; planArtwork(); });
  }
}, { root: scroll });
let mountedBounds, mountedGeometry, mountedFinite, forceFrame = false;
const isDetail = page => ['folder', 'album', 'artist', 'all', 'playlist', 'favorites'].includes(page.kind);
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
  const job={panel,reduced, animation: panel && playSeamFlipOut(panel,scene.dataset.bravaisSeamAxis === 'y' ? 'x' : 'y',reduced)};
  seamFlip=job; return job;
}
async function commitRail(job, commit) {
  const result=job.animation && await job.animation.finished.catch(()=>null);
  if (job!==seamFlip || stopped || (job.animation && !result)) return false;
  cancelRailFlip();
  const committed=commit();
  const panel=shownRail();
  if(panel) {
    const entering={panel,animation:playSeamFlipIn(panel,scene.dataset.bravaisSeamAxis === 'y' ? 'x' : 'y',job.reduced)};
    seamFlip=entering;
    entering.animation.finished.then(()=>{if(seamFlip===entering)cancelRailFlip();},()=>{});
  }
  return committed;
}
const flipRail = commit => commitRail(beginRailFlip(),commit);
let homeRailHidden=false, railFocusTarget;
let collectionFolded = false, startSlot = null, posterFilter = false, folderRows = [], folderRowsSource;
const collectionRail = page => ["all","folder","playlist","favorites"].includes(page.kind);
const fullRail = page => collectionRail(page) || ((posterFilter || collectionFolded) && isPoster(page));
const isPoster = page => page.kind === "album" || page.kind === "artist";
const say = (message = '') => { status.textContent = message; };
const report = error => {
  if (error?.code === 'PERMISSION_DENIED') {
    say('曲库权限未获授权。请在插件详情里检查权限后重新打开。');
  } else say(error?.message || '暂时无法连接 Mono');
};
function reportAction(error, label) {
  if (stopped || error?.code === 'CANCELLED' || error?.code === 'PLUGIN_DISABLED') return;
  const detail = typeof error?.message === 'string' ? error.message.trim() : '';
  const message = (detail ? label + '：' + detail : label).slice(0, 400);
  if (!notificationDirectory) { report(error); return; }
  notificationRequest ??= acquire('mono.notifications', notificationDirectory).catch(() => null);
  void notificationRequest.then(handle => {
    if (stopped) return;
    if (!handle) { report(error); return; }
    return handle.call('showNotification', { message, type: 'error' });
  }).catch(() => { if (!stopped) report(error); });
}
const format = value => { const n = Math.floor(Math.max(0, Number(value) || 0)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
async function openNativeLyrics() {
  if (!client || !shellLyricsAvailable || stopped || !playbackPath(transportSource())) return;
  try { await client.request('page.lyrics.open', { moveBackground:false }); }
  catch (error) { if (!stopped) report(error); }
}
const transport = mountFoliaTransport($('transport'), { report, openTitle: openNativeLyrics });
const sourceSearch = createSourceSearch({
  seam:$('seam'), anchor:$('search-button'),
  acquire:id => {
    if (!notificationDirectory) throw Error('Mono 服务尚未连接');
    return acquire(id,notificationDirectory);
  },
  play:playQueuedTrack,
  append:track => {
    if (!queue?.descriptor.methods.append) throw Error('播放队列未就绪');
    return queue.call('append',{track:queueTrack({raw:track})});
  },
  change:active => {
    scene.classList.toggle('is-source-search',active);
    monoSettings?.setRailVisible(!active && !$('seam-content').hidden && !homeRailHidden && !homeDirectory.active);
    schedule();
  },
  report:reportAction,
});
const transportVolume = createTransportVolume({ report:error => reportAction(error,'音量调节失败') });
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
const lattice = mountLattice({ onArtwork: planArtwork, onVisibilityChange: visible => { monoSettings?.setLatticeVisible(visible); schedule(); }, onPlay: card => void playQueuedTrack(queueTrack(card)), onToggle: () => $('pause').click(), onSeek: seconds => command('seek', {seconds}),
  openPlayer: openNativeLyrics,
  canOpenPlayer: () => shellLyricsAvailable, onOpenSettings: openWallPreferences,
  previous: () => $('previous').click(), next: () => $('next').click(),
  canPrevious: () => transportQueue.canStep('previous',transportSource()),
  canNext: () => transportQueue.canStep('next',transportSource()),
  modeAction: () => transportQueue.can('setPlaybackMode')
    ? {mode:transportQueue.mode,busy:transportQueue.modeBusy,
       run:()=>transportQueue.cycleMode(error => reportAction(error,'切换播放模式失败'))} : undefined,
  favoriteAction: card => songActions.favoriteAction(card), playlistAction: (card, button) => songActions.playlistAction(card, button),
  loadLyrics: readLatticeLyrics, isCurrent: card => Boolean(playbackPath(playback.currentPath) && playbackPath(playback.currentPath) === playbackPath(card?.raw?.path)) });
const resolveQueueTrack = entry => typeof entry === 'number' ? client?.libraryTrack(entry) : entry;
const transportQueue = createTransportQueue({ report, resolveTrack: resolveQueueTrack, changed: snapshot => {
  songActions.acceptQueue(snapshot); lattice.update(snapshot, resolveQueueTrack); updateTransport();
} });
let activeMetadata = null, restoredPlayback = null, activeMetadataPath, activeMetadataEpoch = 0;
let monoSettings, wallSettings;
let wallAppearance = defaultWallSettings, lastBackdropRequest;
function syncHomeBackdrop(exposed) {
  const active = !lattice.visible && exposed;
  const blur = active && wallAppearance.backdropBlur, lyrics = active && wallAppearance.backdropLyrics;
  const key = String(active) + String(blur) + String(lyrics);
  if (!client || key === lastBackdropRequest) return;
  lastBackdropRequest = key;
  // Optional whole-window host capability; never create a replacement background.
  void (active
    ? client.request('page.lyrics.open',{showLyrics:false,blur,wallLyrics:lyrics})
    : client.request('page.lyrics.background.close',{})).catch(() => {});
}
let lastLocalSource = 'home';
let poseBeforeDirectory;
const homeDirectory = mountHomeDirectory($('seam'), {
  changed(change, query) {
    if (change === 'open') {
      poseBeforeDirectory = camera.snapshot();
      sourceSearch.close();
      $('seam-content').inert = true;
      scene.classList.add('is-directory-batch');
      refreshFilter(true);
    } else if (change === 'close') {
      $('seam-content').inert = false;
      scene.classList.remove('is-directory-batch');
      if (!stopped && !navigationPending) refreshFilter(true,poseBeforeDirectory);
      poseBeforeDirectory = undefined;
    } else if (change === 'filter' || change === 'data') {
      if (change === 'filter') filter.value = query;
      refreshFilter(false);
    } else schedule();
  },
  async load(kind, signal) {
    const [tracks, directories] = await Promise.all([
      library.call('list', {}, { signal }),
      kind === 'home' ? library.call('directories', {}, { signal }) : [],
    ]);
    return directoryRows(kind, tracks, directories);
  },
  play: tracks => collectionAction(true, false, tracks.map(trackCard)),
  remove: paths => library.call('removeFolders', { paths }, { timeoutMs: 30000 }),
  async create(tracks, name, signal) {
    if (signal.aborted) return;
    if (!playlistService?.descriptor.methods.createPlaylist) throw new Error('Mono 未授权创建歌单');
    const selectedTracks = tracks.map(raw => {
      const track = queueTrack({ raw });
      if (track && !track.sourceProviderId && !track.sourceId) {
        // This is still a Track. The local library owns lyrics and other large metadata.
        delete track.lyrics;
        delete track.sourceRaw;
      }
      return track;
    });
    if (selectedTracks.some(track => !track)) throw new Error('所选歌曲中有一首没有可用的路径');
    await playlistService.call('createPlaylist', { name, tracks:selectedTracks, cover:null }, { timeoutMs:30000, signal });
  },
  failed: reportAction,
});
const foliaHome = mountFoliaHome({
  onImportFolder: async () => {
    if (!client?.canSelectFolder || !library?.descriptor.methods.startScan || stopped || navigationPending) return;
    try { await client.importFolder(directoryId => library.call('startScan', { directoryId })); }
    catch (error) { reportAction(error, '无法导入文件夹'); }
  },
  onDirectory: button => { if (library && !navigationPending) void homeDirectory.open(selected.kind,button,filter.value); },
  onLattice: button => lattice.open(button),
  onSource: source => void open(all(source === 'mono' ? 'playlists' : lastLocalSource)),
});
lattice.settingsButton.replaceChildren($('look').querySelector('svg').cloneNode(true));
const artistPoster = mountArtistPoster($('artist-poster'), {
  back: () => $('back').click(), library: () => void open(all('home')), filter: () => openPosterFilter(),
  play: () => collectionAction(true),
  enqueue: () => collectionAction(false), playSong: playCard, list: origin => collectionList.open('tracks', origin),
});
let listHovered = null;
const collectionList = mountCollectionList($('all-songs-list-panel'), $('all-songs-list-entries'), {
  format,
  onFilter(query) { filter.value = $('all-songs-filter').value = query; refreshFilter(false); },
  onFold: () => setCollectionFolded(true),
  onPlay: shuffle => collectionAction(true, shuffle),
  onEnqueue: () => collectionAction(false),
  onLocate(card) {
    const rank = visibleCards.indexOf(card);
    if (rank < 0) return;
    const plan = currentWallPlan();
    const slot = plan.finite?.order[rank] ?? nearestSongSlot(plan, visibleCards.length, rank, startSlot);
    if (slot) focusPoster(slot.key, true);
  },
  onTrack: playCard, onFolder: folder => open(folder), onVisibility: () => { updateAlbum(); schedule(); }, onHover(track) {
    listHovered = track;
    for (const { tile, card } of nodes.values()) tile.classList.toggle('is-list-highlighted', Boolean(track && card.id === track.id));
  }, isCurrent: card => trackPlayback(card).current,
});
const songActions = createSongActions({
  open, playCard, trackPlayback, format, report, changed: syncAllSongActions,
  canEnterPlayback: () => shellLyricsAvailable,
  enterPlayback: openNativeLyrics,
  playlistCover: (card, origin) => {
    const image = origin?.closest('.poster,.lattice-poster')?.querySelector('img');
    return (image?.naturalWidth && image.currentSrc) || leases.get(artKey(card, card.artwork))?.url;
  },
  reportPlaylist: error => reportAction(error,'无法保存到歌单'),
});
function syncAllSongActions() {
  for (const { tile, card } of nodes.values()) if (card.kind === 'track') songActions.sync(tile, card);
  collectionList.paint();
  if (lattice.visible) lattice.refresh();
  updateTransport();
}
function closeLease(lease) { if (lease?.id) retirements.push(lease.id); }
function imageNeedsCover(img, key) {
  const state = img && paintedCovers.get(img);
  return Boolean(img && (!state || state.key !== key || !state.loaded || img.getAttribute('src') !== state.url));
}
function groupNeedsCover(group) {
  return group.tiles.some(tile => imageNeedsCover(tile.querySelector('img'), group.key));
}
function armCoverRetry() {
  clearTimeout(coverRetryTimer);
  let next = Infinity;
  const now = performance.now();
  for (const [key, failure] of coverFailures) {
    if (wantedCovers.has(key) && failure.at > now) next = Math.min(next, failure.at);
  }
  if (Number.isFinite(next)) coverRetryTimer = setTimeout(fillArtwork, Math.max(1, next - now));
}
function coverFailed(key, lease) {
  if (stopped) return;
  if (lease) {
    if (leases.get(key) !== lease) return;
    leases.delete(key); closeLease(lease);
  }
  if (wantedCovers.has(key)) {
    const attempts = (coverFailures.get(key)?.attempts ?? 0) + 1;
    coverFailures.set(key, { attempts, at: attempts >= 3 ? Infinity : performance.now() + 200 * attempts });
  }
  armCoverRetry();
}
function paintCover(group, lease) {
  const {key} = group;
  for (const tile of group.tiles) {
    const img = tile.querySelector('img');
    if (!imageNeedsCover(img, key)) continue;
    const prior = paintedCovers.get(img);
    if (prior?.key === key && prior.url === lease.url && img.getAttribute('src') === lease.url) continue;
    const state = { key, url: lease.url, loaded: false };
    paintedCovers.set(img, state);
    img.onload = () => {
      if (paintedCovers.get(img) !== state || img.getAttribute('src') !== state.url) return;
      state.loaded = true;
      if (tile.id === "album-media") updatePosterPalette(img, key, "album");
      if (tile.id.startsWith("artist-sample-")) updatePosterPalette(img, key, "artist");
      if (leases.get(key) === lease) coverFailures.delete(key);
    };
    img.onerror = () => {
      if (paintedCovers.get(img) !== state || img.getAttribute('src') !== state.url) return;
      img.removeAttribute('src');
      if (lease.direct) directCoverFailures.add(key);
      else coverFailed(key, lease);
      fillArtwork();
    };
    img.src = lease.url;
  }
}
function trimCovers() {
  clearTimeout(coverExpiry);
  const now = performance.now();
  const idle = [...leases].filter(([key]) => !wantedCovers.has(key)).sort((a,b) => a[1].seen - b[1].seen);
  while (idle.length && (now - idle[0][1].seen >= COVER_TTL || leases.size >= MAX_COVERS)) {
    const [key, lease] = idle.shift();
    leases.delete(key); closeLease(lease);
  }
  if (idle.length) coverExpiry = setTimeout(() => { trimCovers(); fillArtwork(); },
    Math.max(1, COVER_TTL - (performance.now() - idle[0][1].seen)));
}
function planArtwork() {
  if (stopped) return;
  const previous = [...wantedCovers.keys()];
  wantedCovers.clear();
  const now = performance.now();
  const register = (tile, card, visible = true) => {
    if (!tile || !card.artwork || tile.classList.contains('is-see-through')) return;
    // Keep Mono's cover variant and cache version. Only request a lease if direct display fails.
    const source = card.artwork;
    const key = artKey(card, source);
    // Cap only prefetch. Never exclude a visible tile due to its position in the list.
    if (!visible && !wantedCovers.has(key) && wantedCovers.size >= 48) return;
    const displaySource = imageDisplaySource(source);
    const direct = displaySource && versionedImageSource(displaySource, card.coverVersion);
    const group = wantedCovers.get(key) || { key, card, source, visible, direct, tiles: [] };
    group.tiles.push(tile); wantedCovers.set(key, group);
    const leased = leases.get(key);
    if (leased) { leased.seen = now; paintCover(group, leased); }
    else if (direct && !directCoverFailures.has(key)) paintCover(group, { url: direct, direct: true });
  };
  if (lattice.visible) {
    for (const {tile, card} of lattice.artwork) register(tile, card);
  } else {
    if (selected.kind === 'album') register($('album-media'), selected);
    if (selected.kind === 'artist') {
      const samples = artistPosterSamples(cards);
      const keys = samples.map(card => artKey(card, card.artwork));
      if (keys.join() !== artistSampleKeys.join()) {
        artistSampleKeys = keys;
        artistSampleValues = new Map(keys.filter(key => artistSampleValues.has(key)).map(key => [key,artistSampleValues.get(key)]));
        showArtistPalette(artistPosterPalette(interleaveArtistColors(keys.map(key => artistSampleValues.get(key)))));
      }
      const libraryArtist = homeIndex?.artists.find(card => card.key === selected.key && card.artwork);
      const portrait = selected.artwork ? selected : libraryArtist || samples[0];
      if (portrait) for (const id of ['artist-backdrop','artist-portrait']) register($(id), portrait);
      samples.forEach((card,index) => register($('artist-sample-' + index), card));
    }
    const inView = [...nodes.values()];
    const add = ({tile,card}, visible) => register(tile, selected.kind === 'album' ? albumWall.artworkFor(card) : card, visible);
    const visible = view => view.actualVisible ?? view.visible;
    for (const view of inView) if (visible(view)) add(view, true);
    for (const view of inView) if (view.warm && !visible(view)) add(view, false);
  }
  for (const key of previous) {
    const lease = leases.get(key);
    if (lease && !wantedCovers.has(key)) lease.seen = now;
  }
  for (const key of directCoverFailures) if (!wantedCovers.has(key)) directCoverFailures.delete(key);
  for (const key of coverFailures.keys()) if (!wantedCovers.has(key)) coverFailures.delete(key);
  trimCovers();
  fillArtwork();
}
function fillArtwork() {
  if (!artwork || stopped) return;
  // Open and close both count against the same host request budget.
  while (artworkPending < 4) {
    if (retirements.length) {
      artworkPending++;
      void artwork.call('close', { id: retirements.shift() }).catch(() => {}).finally(() => { artworkPending--; fillArtwork(); });
      continue;
    }
    const now = performance.now();
    const next = [...wantedCovers].find(([key, group]) => !leases.has(key) && !coversInFlight.has(key)
      && (!group.direct || directCoverFailures.has(key))
      && (coverFailures.get(key)?.at ?? 0) <= now && groupNeedsCover(group));
    if (!next) { armCoverRetry(); return; }
    if (leases.size + coversInFlight.size >= MAX_COVERS) {
      if (!next[1].visible) return;
      // Under pressure free a retained lease or one whose visible images have already loaded.
      // The same mounted img keeps displaying the loaded pixels; it is not assigned a new URL.
      const releasable = [...leases].find(([key]) => !wantedCovers.has(key)) ??
        [...leases].find(([key]) => !groupNeedsCover(wantedCovers.get(key)));
      if (!releasable) return;
      const [key, lease] = releasable;
      leases.delete(key); closeLease(lease);
      continue;
    }
    const [key, { card, source }] = next;
    coversInFlight.add(key); artworkPending++;
    const args = { artwork: source, original: false, ...(Number.isSafeInteger(card.artId) && card.artId > 0 ? { trackId: card.artId } : {}) };
    void artwork.call('open', args).catch(() => null).then(lease => {
      const current = wantedCovers.get(key);
      if (stopped) return;
      if (!lease?.id || !lease?.url) { coverFailed(key); return; }
      // Keep successful arrivals even if the tile passed out of view during the read.
      const entry = { ...lease, seen: performance.now() };
      leases.set(key, entry);
      if (current) paintCover(current, entry);
      trimCovers();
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
async function playCollection(source, track, query) {
  const service = source.type === 'favorites' ? await favoriteReader()
    : source.type === 'playlist' ? await playlistReader() : library;
  if (!service?.descriptor.methods.play) throw Error('集合播放服务不可用');
  if (!stopped) await service.call('play', { source, track, query }, { timeoutMs: 30000 });
}
async function playQueuedTrack(track) {
  if (!track?.path || trackCommandPending || albumBusy || !player || stopped) return;
  trackCommandPending = true;
  try { await player.call('play', { track: queueTrack({ raw: track }) }, { timeoutMs: 30000 }); }
  catch (error) { reportAction(error, '播放失败'); }
  finally { trackCommandPending = false; }
}
async function playCard(card) {
  if (trackCommandPending || albumBusy || stopped) return;
  trackCommandPending = true;
  try {
    const { current, playing } = trackPlayback(card);
    if (current) {
      await command(playing ? 'pause' : 'resume');
      return;
    }
    const track = queueTrack(card);
    if (!track) return;
    const source = sourceForPage(selected);
    if (source) await playCollection(source, track, filter.value.trim());
    else if (player) await player.call('play', { track }, { timeoutMs: 30000 });
  } catch (error) {
    reportAction(error, '播放失败');
  } finally { trackCommandPending = false; }
}
function makePoster(card, rank, key) {
  const tile = document.createElement(card.kind === 'track' ? 'div' : 'button');
  tile.className = 'poster lattice-poster bravais-tile-face' + (['album','folder','playlist','favorites','all'].includes(card.kind) ? ' is-stack' : ''); tile.type = 'button';
  if (isSavedPage(card.kind)) tile.dataset.collectionKind = card.kind;
  tile.setAttribute('aria-label', card.kind === 'track' ? '展开 ' + card.title : '打开 ' + card.title);
  if (card.kind === 'track') { tile.tabIndex = 0; tile.setAttribute('role', 'button'); }
  const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
  img.onerror = () => img.removeAttribute('src');
  const label = document.createElement('span'); label.className = 'mark lattice-poster-badge';
  label.textContent = card.kind === 'track' ? String(rank + 1).padStart(2, '0')
    : (card.kind === 'album' ? '专辑' : card.kind === 'folder' ? '文件夹' : card.kind === 'artist' ? '艺人' : card.kind === 'playlist' ? '歌单' : card.kind === 'favorites' ? '♡ 歌单' : '歌曲') + (Number.isFinite(card.count) ? ' · ' + card.count : '');
  const copy = document.createElement('span'); copy.className = 'copy lattice-poster-copy';
  const name = document.createElement('strong'); name.textContent = card.title;
  const subtitle = document.createElement('small'); subtitle.textContent = card.subtitle || '本地';
  const tint = document.createElement('span'); tint.className = 'lattice-poster-tint';
  const shade = document.createElement('span'); shade.className = 'lattice-poster-shade bravais-focus-shade'; shade.ariaHidden = 'true';
  const dim = document.createElement('span'); dim.className = 'lattice-poster-lights-out'; dim.ariaHidden = 'true';
  copy.append(name, subtitle); tile.append(img);
  if (card.kind === 'track') tile.append(shade);
  tile.append(tint, label, copy, dim);
  const activate = () => {
    if (homeDirectory.toggle(card)) return;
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
function render(force = true) {
  frame = 0;
  force ||= forceFrame;
  forceFrame = false;
  if (stopped || scroll.clientWidth < 1 || scroll.clientHeight < 1) return;

  const plan = currentWallPlan();
  const seam = $('seam');
  paintWallSeamOrientation(scene,seam,plan);
  paintSeamCutout(scene,plan);
  syncHomeBackdrop(plan.look !== "solid" || scene.hasAttribute("data-folia-cutout"));
  seam.style.transform = plan.seam;
  seam.style.visibility = plan.geometry.seam.width > 27 ? 'visible' : 'hidden';
  if (scene.classList.contains('artist-mode')) {
    const args = { width:plan.targetWidth, height:plan.view.height, deg:plan.geometry.tilt.deg };
    const safeKey = [args.width,args.height,args.deg].join(':');
    if (safeKey !== lastArtistSafeArea) {
      lastArtistSafeArea = safeKey;
      const { scale, offsetY } = posterSafeArea(args);
      const poster = $('artist-poster');
      poster.style.setProperty('--bravais-poster-safe-scale',scale.toFixed(4));
      poster.style.setProperty('--bravais-poster-safe-y', offsetY.toFixed(1) + 'px');
    }
  }
  seam.toggleAttribute('data-mono-seam-opening',plan.opening);
  if (plan.opening) seam.style.setProperty('--mono-seam-content-width',plan.targetWidth+'px');
  if (plan.opening) schedule();
  seam.style.setProperty('--mono-seam-bleed-top', plan.seamBleed.top + 'px');
  seam.style.setProperty('--mono-seam-bleed-bottom', plan.seamBleed.bottom + 'px');
  if (!sourceSearch.paint(plan.view.width,plan.geometry.seam.width,plan.view.height)) {
    $('seam-content').style.opacity = String(plan.geometry.contentOpacity);
  }
  $('seam-recenter').hidden = plan.geometry.seam.width > 38;
  $('seam-recenter').dataset.side = plan.geometry.tab.side === 'right' ? 'right' : 'left';
  if (railFocusTarget && !plan.opening) {
    const target = $(railFocusTarget);
    if (!target.hidden && (railFocusTarget === 'seam-recenter' || plan.geometry.seam.width > 38)) target.focus({preventScroll:true});
    railFocusTarget=undefined;
  }
  worlds.left.style.transform = plan.left; worlds.right.style.transform = plan.right;
  const geometryKey = [plan.anchorX, plan.anchorY, plan.geometry.seam.axis, plan.view.width, plan.view.height, plan.view.scale,
    plan.geometry.tilt.deg, plan.geometry.seam.width].join(':');
  if (!force && !plan.opening && focusChangeAt === null && geometryKey === mountedGeometry &&
      plan.finite === mountedFinite && !needsWallCull(plan.visible, mountedBounds, BRAVAIS_CULL_EDGE_MARGIN)) return;
  mountedBounds = plan.bounds; mountedGeometry = geometryKey; mountedFinite = plan.finite;
  const current = playbackPath(playback.currentPath);
  const here = Boolean(current && cards.some(card => card.kind === 'track' && playbackPath(card.raw?.path) === current));
  paintLocator(Boolean(current && (isDetail(selected) || here)), here);
  const changeAt = focusChangeAt;
  focusChangeAt = null;
  const required = new Set();
  let revealTarget;
  const plateInputs = [];
  const cells = posterWindow(plan, visibleCards, focused, startSlot, plateInputs);
  wallTransparency.update(plateInputs, plan.anchorX, plan.anchorY);
  for (const cell of cells) {
    const identity = [cell.card.kind, cell.card.key ?? cell.card.id, cell.card.artwork];
    if (isSavedPage(selected.kind)) identity.push(cell.card.title, cell.card.subtitle, cell.card.count);
    const key = renderEpoch + ':' + cell.key + ':' + JSON.stringify(identity);
    required.add(key);
    let view = nodes.get(key);
    const world = worlds[cell.side];
    let jumpedWorld = false;
    if (!view) {
      view = { tile: makePoster(cell.card, cell.rank, cell.key), card: cell.card, slot: cell.key };
      nodes.set(key, view);
      world.append(view.tile);
      observedTiles.set(view.tile, view);
      visibleArtwork.observe(view.tile);
    } else if (view.tile.parentNode !== world) {
      world.append(view.tile);
      jumpedWorld = true;
    }
    const expanded = cell.key === focused;
    if (expanded && changeAt !== null) revealTarget = cell;
    view.tile.classList.toggle('is-expanded', expanded);
    const seeThrough = plan.look === 'clear' && !expanded;
    view.tile.classList.toggle('is-see-through', seeThrough);
    view.cell = cell;
    view.identity = (seeThrough ? '~' : '') + JSON.stringify(identity);
    const batch = homeDirectory.active;
    const checked = batch && homeDirectory.selected(view.card);
    const wasBatch = view.tile.hasAttribute('aria-pressed');
    if (batch || wasBatch) {
      view.tile.classList.toggle('is-directory-selected', Boolean(checked));
      view.tile.classList.toggle('is-directory-dimmed', batch && !checked);
    if (batch) view.tile.setAttribute('aria-pressed',String(Boolean(checked)));
    else view.tile.removeAttribute('aria-pressed');
    let mark = view.tile.querySelector('.bravais-tile-check');
    if (checked && !mark) {
      mark = document.createElement('span');
      mark.className = 'bravais-tile-check'; mark.dataset.bravaisSelected = '';
      mark.setAttribute('aria-hidden','true');
      mark.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>';
      view.tile.append(mark);
    } else if (!checked) mark?.remove();
    }
    view.tile.classList.toggle('is-list-highlighted', Boolean(listHovered && view.card.kind === 'track' && listHovered.id === view.card.id));
    if (view.card.kind === 'track') songActions.sync(view.tile, view.card, expanded);
    reflow.place(view, cell, changeAt, jumpedWorld);
    if (selected.kind === 'album') albumWall.decorate(view.tile, cell, view.drawn ?? cell);
    const offset = plan.geometry[cell.side];
    const y = cell.y * plan.view.scale + offset.y, x = cell.x * plan.view.scale + offset.x;
    view.visible = y < plan.view.height && x < plan.view.width
      && y + cell.height * plan.view.scale > 0 && x + cell.width * plan.view.scale > 0;
    const reserve = (BRAVAIS_OVERSCAN - BRAVAIS_CULL_EDGE_MARGIN) * plan.view.scale;
    view.warm = y < plan.view.height + reserve && x < plan.view.width + reserve
      && y + cell.height * plan.view.scale > -reserve && x + cell.width * plan.view.scale > -reserve;
  }
  for (const [key, view] of nodes) if (!required.has(key)) {
    visibleArtwork.unobserve(view.tile); observedTiles.delete(view.tile);
    reflow.drop(view); view.tile.remove(); nodes.delete(key);
  }
  planArtwork();
  monoSettings?.setRailVisible(!$('seam-content').hidden && !homeRailHidden && !homeDirectory.active && !sourceSearch.open);
  if (revealTarget) revealCover(camera, plan, revealTarget, scroll, $('transport'), centerFocus);
  return plan;
}
function currentWallPlan() {
  const listOpen = !$('all-songs-list-panel').hidden;
  return camera.frame(isDetail(selected), $('tilt').checked, isPoster(selected) && !posterFilter && !listOpen,
    homeDirectory.active || filter.value.trim() || (wallAppearance.homeFiniteWall && !isDetail(selected)) ? { count: visibleCards.length, capacity: cards.length } : null,
    listOpen ? 'panel' : homeDirectory.active ? 'directory' : sourceSearch.open ? 'search' : fullRail(selected) ? (collectionFolded ? 'spine' : 'full') : null,
    (homeRailHidden || scene.hasAttribute('data-lattice-seam-closed')) && !isDetail(selected),
    scene.dataset.light, scene.dataset.light === 'soft' ? Number($('wall-windows').value || 3) : 0, wallAppearance.seamDirection);
}
function schedule(force = true) {
  forceFrame ||= Boolean(force);
  if (!frame && !stopped) frame = requestAnimationFrame(() => render(false));
}
scene.addEventListener('mono:lattice-seam', schedule);
function refreshFilter(reset = true, pose) {
  focusChangeAt = null;
  const previousCards = visibleCards;
  if (reset) reflow.dispose();
  visibleCards = homeDirectory.active && filter.value.trim()
      ? cards.filter(card => homeDirectory.matches(card) ?? filterCards([card],filter.value).length > 0)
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
  const listOpen = !$('all-songs-list-panel').hidden;
  const album = selected.kind === 'album';
  scene.classList.toggle('album-mode', album && !posterFilter && !collectionFolded && !listOpen);
  const artist = selected.kind === "artist";
  scene.classList.toggle("artist-mode", artist && !posterFilter && !collectionFolded && !listOpen);
  scene.classList.toggle("artist-wall", artist && !posterFilter);
  $("artist-poster").hidden = !artist || posterFilter || collectionFolded || listOpen;
  if (artist && selected !== paintedArtist) {
    paintedArtist = selected; artistSampleKeys = []; artistSampleValues.clear(); showArtistPalette(null);
  } else if (!artist && paintedArtist) {
    paintedArtist = undefined; artistSampleKeys = []; artistSampleValues.clear(); showArtistPalette(null);
  }
  if (artist) artistPoster.update(selected, visibleCards, loading, Boolean(queue?.descriptor.methods.append));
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
  collectionList.update(selected, visibleCards, folderRows, filter.value,
    transportQueue.can('setPlaybackMode'), Boolean(queue?.descriptor.methods.append));
  $('album-poster').hidden = !album || posterFilter || collectionFolded || listOpen;
  $('poster-filter-close').hidden = !posterFilter;
  $('all-songs-panel').hidden = !fullCollection || collectionFolded || listOpen;
  $('all-songs-spine').hidden = !fullCollection || !collectionFolded;
  $('all-songs-total').textContent = loading ? '正在读取曲库…' : cards.filter(card => card.kind === 'track').length + ' 首';
  const matches = $('all-songs-matches');
  matches.hidden = !filter.value.trim();
  matches.textContent = artist ? visibleCards.filter(card => card.kind === 'track').length + ' 首歌 · ' +
    visibleCards.filter(card => card.kind === 'album').length + ' 张专辑' : visibleCards.length + ' 首';
  $('all-songs-panel').querySelector('.bravais-seam-filter-field').classList.toggle('has-query', !matches.hidden);
  const hasTracks = visibleCards.some(card => card.raw?.path);
  $('all-songs-play').disabled = !hasTracks;
  $('all-songs-shuffle').disabled = !hasTracks || !transportQueue.can('setPlaybackMode');
  $('all-songs-enqueue').disabled = !hasTracks || !queue?.descriptor.methods.append;
  $('all-songs-list').disabled = !visibleCards.length;
  if (!album) return;
  const title = $('album-title'), albumArtist = cards.find(card => card.subtitle)?.subtitle;
  if (posterIdentity !== selected) {
    posterIdentity = selected;
    showAlbumPalette(null);
    $('album-crumb').textContent = selected.title;
    // Keep closing punctuation with the preceding word and opening marks with the next word.
    const words = [];
    let leading = '';
    for (const token of titleWords(selected.title)) {
      if (/^[（(［\[【《〈「『]+$/u.test(token.text)) { leading += token.text; continue; }
      if (/^[）)］\]】》〉」』、，。！？：；]+$/u.test(token.text) && words.length) {
        words[words.length - 1].text += token.text; continue;
      }
      words.push({ text: leading + token.text, hero: token.hero });
      leading = '';
    }
    if (leading) words.push({ text: leading, hero: false });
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
    const slope = Math.abs(plan.divider.left - plan.divider.right);
    poster.style.setProperty('--bravais-album-divider-left', (56 + Math.min(slope, 5) / 2) + 'cqh');
    poster.style.setProperty('--bravais-album-divider-right', (56 - Math.min(slope, 5) / 2) + 'cqh');
    const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
    const columns = text => [...text].reduce((sum,ch)=>sum+(wide.test(ch)?1.02:.62),0);
    poster.style.setProperty('--bravais-album-title-columns', String(Math.max(2, columns(selected.title)/3, ...selected.title.split(/\s+/).filter(word=>!wide.test(word)).map(columns))));
    poster.style.setProperty('--bravais-album-hero-x',plan.hero.x+'em');
    poster.style.setProperty('--bravais-album-hero-y',plan.hero.y+'em');
    poster.style.setProperty('--bravais-album-hero-deg',plan.hero.deg+'deg');
    poster.style.setProperty('--bravais-album-cover-deg', plan.coverDeg + 'deg');
    poster.style.setProperty('--bravais-album-tape-x', plan.tape.x + '%');
    poster.style.setProperty('--bravais-album-tape-deg', plan.tape.deg + 'deg');
    poster.style.setProperty('--bravais-album-underline', plan.underline + '%');
  }
  $('album-artist').textContent = albumArtist || '';
  $('album-count').textContent = `${cards.length || selected.count || 0} 首`;
  $('album-play').disabled = !hasTracks;
  $('album-enqueue').disabled = !hasTracks || !queue?.descriptor.methods.append;
  $('album-list').disabled = !visibleCards.length;
}
async function collectionAction(play, shuffle = false, selection) {
  if (albumBusy || trackCommandPending) {
    if (selection) throw Error('播放队列正在处理另一项操作');
    return;
  }
  const source = play && !selection ? sourceForPage(selected) : undefined;
  const query = filter.value.trim();
  const epoch = loadEpoch;
  albumBusy = true;
  try {
    if (source) {
      if (!visibleCards.some(card => card.raw?.path)) return;
      if (shuffle && transportQueue.mode !== 'shuffle') {
        if (!transportQueue.can('setPlaybackMode')) throw Error('无法切换随机播放');
        await queue.call('setPlaybackMode', { playbackMode: 'shuffle' });
      }
      if (!stopped && epoch === loadEpoch) await playCollection(source, undefined, query);
      return;
    }
    const tracks = (selection ?? visibleCards).map(queueTrack).filter(Boolean);
    if (!tracks.length) throw Error('没有可播放的歌曲');
    if (play) {
      if (!player || !transportQueue.can('replaceQueue')) throw Error('播放队列服务不可用');
      const { playbackMode } = transportQueue.snapshot ?? await queue.call('readQueue', {});
      if (stopped || epoch !== loadEpoch) return;
      const track = playbackMode === 'shuffle' ? tracks[Math.floor(Math.random() * tracks.length)] : tracks[0];
      await player.call('play', { track }, { timeoutMs: 30000 });
      if (stopped || epoch !== loadEpoch) return;
      await queue.call('replaceQueue', { tracks, playbackMode, crossfadePlayback: false, crossfadeDurationMs: 3000 }, { timeoutMs: 30000 });
    } else {
      if (!queue?.descriptor.methods.append) throw Error('播放队列服务不可用');
      await queue.call('append', { tracks }, { timeoutMs: 30000 });
      if (!stopped && epoch === loadEpoch) say('已加入播放队列');
    }
  } catch (error) {
    if (selection) throw error;
    if (!stopped && epoch === loadEpoch) report(error);
  }
  finally { albumBusy = false; }
}
function markHomeTab(kind) {
  if (['home','albums','artists'].includes(kind)) lastLocalSource = kind;
  foliaHome.sync(kind);
  document.querySelectorAll('#seam [data-page]').forEach(button => {
    const active = button.dataset.page === kind;
    button.setAttribute('aria-current', String(active));
    if (button.classList.contains('bravais-seam-section')) button.classList.toggle('is-active', active);
  });
}
function updateNavigation() {
  markHomeTab(selected.kind);
  scene.classList.toggle('detail', isDetail(selected));
  $('title').textContent = homeTabs.has(selected.kind) ? views.home : selected.title || views[selected.kind];
  const eyebrow = $('eyebrow');
  eyebrow.hidden = !isDetail(selected);
  eyebrow.textContent = eyebrow.hidden ? '' : '曲库';
  $('back').hidden = homeTabs.has(selected.kind) || !history.length;
}
function followRecentPlayback() {
  const target = recentReveal;
  if (!target || target.page !== selected || target.path !== playbackPath(playback.currentPath) || lattice.visible) return;
  recentReveal = undefined;
  const rank = visibleCards.findIndex(card => card.kind === 'track' && playbackPath(card.raw?.path) === target.path);
  if (rank < 0) return; // Keep an active filter rather than taking the user out of it.
  const plan = currentWallPlan();
  const slot = plan.finite?.order[rank] ?? nearestSongSlot(plan, visibleCards.length, rank, startSlot);
  if (slot) focusPoster(slot.key, true);
}
async function loadPage({ reset = true, pose, reuseHomeIndex = false } = {}) {
  if (!library) return;
  const page = selected, epoch = ++loadEpoch, request = requestForPage(page);
  const followRecent = !reset && recentReloadPage === page;
  if (followRecent) recentReloadPage = undefined;
  loading = true;
  pageCall?.abort(); pageCall = new AbortController();
  const options = { signal: pageCall.signal };
  $('album-retry').hidden = true;
  const cached = reuseHomeIndex && homeIndex?.[page.kind];
  if (reset && !cached) { cards = []; refreshFilter(true, pose); say('正在读取曲库…'); }
  try {
    let next;
    if (cached) next = cached;
    else if (isPlaylistPage(page.kind)) {
      const items = playlistSource.load(options);
      if (page.kind === 'playlists') {
        const favorites = favoriteReader()
          .then(handle => handle.call('favorites', {}, options)).catch(() => undefined);
        next = playlistCards(...await Promise.all([items, favorites]));
      } else next = tracksForPlaylist(await items, page.key);
    }
    else if (page.kind === 'favorites') {
      const handle = await favoriteReader();
      next = tracksForFavorites(await handle.call('favorites', {}, options));
    }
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
    if (followRecent) {
      const previous = playbackPath(cards[0]?.raw?.path), newest = playbackPath(next?.[0]?.raw?.path);
      // Only a newly promoted song needs tracking. Wait for the playback event
      // when the history snapshot arrives first, rather than focusing a stale song.
      if (newest && newest !== previous) recentReveal = { page, path: newest };
    }
    cards = next ?? []; loading = false; refreshFilter(reset, pose);
    followRecentPlayback();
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
  return (candidates.find(view => view.slot === slot) ?? candidates.find(view => tileIntersectsWall(view.tile)))?.tile;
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
  recentReloadPage = recentReveal = undefined;
  homeDirectory.close();
  clearTimeout(reloadTimer);
  ++loadEpoch; pageCall?.abort();
  if (page.kind === 'album' && source) coverFlight.capture(source, page.key, slot);
  else if (back && from.kind === 'album') coverFlight.leave($('album-media'), from.key);
  else coverFlight.dispose();
  const apply = async () => {
    if (!isCurrent()) return false;
    if (back) history.pop();
    else if (page.kind === 'home' && !tabChange) history = [];
    else if (!tabChange) history.push({ page: from, pose: fromPose, startSlot: fromStart, query: fromQuery, posterFilter, homeRailHidden, collectionFolded });
    collectionList.close();
    closePosterTools();
    if (!isPlaylistPage(page.kind)) playlistSource.leave();
    selected = page; collectionFolded = Boolean(back?.collectionFolded); homeRailHidden=Boolean(back?.homeRailHidden); railFocusTarget=undefined;
    startSlot = back ? back.startSlot : tabChange ? fromStart : targetSlot;
    posterFilter = Boolean(back?.posterFilter);
    filter.value = back?.query ?? ''; $('all-songs-filter').value = filter.value; sourceSearch.close();
    updateNavigation();
    const pose = back?.pose ?? (tabChange ? fromPose : collectionRail(page) ? camera.planCollectionOpening(fromPose,wallAppearance.seamDirection) : undefined);
    const loaded = loadPage({ pose, reuseHomeIndex: homeTabs.has(page.kind) });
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
filter.oninput = () => { if (!navigationPending) wallWave.cancel(); refreshFilter(false); };
scroll.addEventListener('click', event => { if (!event.target.closest?.('.poster') && focused) focusPoster(null); });
$('home-seam-fold').onclick = event => {
  if (navigationPending) return;
  homeRailHidden=true;
  sourceSearch.close();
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
$('album-library').onclick = () => void open(all('home'));
function tileIntersectsWall(tile, field = scroll.getBoundingClientRect(), box = tile.getBoundingClientRect()) {
  return box.right > field.left && box.left < field.right && box.bottom > field.top && box.top < field.bottom;
}
function nearestRailSlot() {
  const seam = $('seam').getBoundingClientRect(), field = scroll.getBoundingClientRect();
  const row = scene.dataset.bravaisSeamAxis === 'y';
  const anchor = row ? {x:field.left+field.width*.38,y:seam.bottom} : {x:seam.right,y:field.top+field.height*.38};
  let best, distance = Infinity;
  for (const {tile,slot} of nodes.values()) {
    const bounds = tile.getBoundingClientRect();
    if (!tileIntersectsWall(tile, field, bounds)) continue;
    const score = Math.hypot((bounds.left+bounds.right)/2-anchor.x,(bounds.top+bounds.bottom)/2-anchor.y);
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
$('album-list').onclick = () => collectionList.open('tracks', $('album-list'));
let openPosterTools;
function closePosterTools(restoreFocus = false) {
  if (!openPosterTools) return false;
  const { menu, trigger } = openPosterTools;
  openPosterTools = null;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger.focus();
  return true;
}
for (const page of ['album', 'artist']) {
  const wrapper = $(page + '-tools-menu'), trigger = $(page + '-more');
  const menu = $(page + '-more-menu'), fold = $(page + '-fold');
  trigger.onclick = () => {
    if (openPosterTools?.menu === menu) { closePosterTools(true); return; }
    closePosterTools();
    openPosterTools = { wrapper, menu, trigger };
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    fold.focus();
  };
  wrapper.addEventListener('focusout', event => {
    if (openPosterTools?.wrapper === wrapper && !wrapper.contains(event.relatedTarget)) closePosterTools();
  });
  fold.onclick = () => { closePosterTools(); setCollectionFolded(true); };
}
document.addEventListener('pointerdown', event => {
  if (openPosterTools && !openPosterTools.wrapper.contains(event.target)) closePosterTools();
}, true);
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
    $(folded ? 'all-songs-expand' : isPoster(selected) && !posterFilter ? selected.kind + '-more' : 'all-songs-fold').focus();
  });
}
$('all-songs-fold').onclick = () => setCollectionFolded(true);
$('all-songs-expand').onclick = () => setCollectionFolded(false);
$('all-songs-list').onclick = () => collectionList.open('tracks');
$('folder-tree').onclick = () => collectionList.open('folders');
const observer = new ResizeObserver(schedule); observer.observe(scroll);
const openBravaisSettings = () => { if (!$('settings').open) $('settings').showModal(); };
function openWallPreferences() {
  if (monoSettings) void monoSettings.open();
  else openBravaisSettings();
}
$('look').onclick = openWallPreferences;
$('close-settings').onclick = () => $('settings').close();
function paintWallLevels(wallLighting, wallBrightness, posterTint, posterTintStrength) {
  const brightness = wallLighting === 'on' ? wallBrightness / 100 : 1;
  const tintLevel = posterTintStrength / 100;
  scene.style.setProperty('--folia-open-brightness', String(brightness));
  scene.style.setProperty('--folia-tint-level', String(tintLevel));
  scene.toggleAttribute('data-folia-dim-lit-wall',brightness < 1);
  lattice.setAppearanceLevels(brightness,tintLevel);
  $('wall-brightness').value = String(wallBrightness);
  $('wall-brightness-field').hidden = wallLighting !== 'on';
  $('wall-brightness-field').querySelector('output').textContent = wallBrightness+'%';
  $('poster-tint-strength').value = String(posterTintStrength);
  $('poster-tint-strength-field').hidden = !posterTint;
  $('poster-tint-strength-field').querySelector('output').textContent = posterTintStrength+'%';
}
function applyWallSettings(appearance) {
  wallAppearance = appearance;
  const { wallLight, wallWindows, wallLighting, wallBrightness, posterTint, posterTintStrength, collectionEdges, collectionTilt } = appearance;
  paintSeamMaterial(scene, appearance);
  const previousLook = scene.dataset.light, count = $('wall-windows').valueAsNumber;
  const changed = previousLook !== wallLight || wallLight === 'soft' && count !== wallWindows;
  const oldFaces = changed && nodes.size && !lattice.visible && !navigationPending ? wallTransparency.capture(nodes) : null;
  $('light').value = scene.dataset.light = wallLight;
  $('wall-windows').value = String(wallWindows);
  $('wall-windows-field').hidden = wallLight !== 'soft';
  $('wall-lighting').value = wallLighting;
  scene.classList.toggle('is-lights-out', wallLighting === 'off');
  lattice.setLightsOut(wallLighting === 'off');
  $('poster-tint').checked = posterTint;
  scene.classList.toggle('has-poster-tint', posterTint);
  lattice.setPosterTint(posterTint);
  paintWallLevels(wallLighting,wallBrightness,posterTint,posterTintStrength);
  $('edges').checked = collectionEdges;
  $('tilt').checked = collectionTilt;
  scene.classList.toggle('has-stack-edges', collectionEdges);
  scene.classList.toggle('tilt', collectionTilt);
  if (oldFaces) {
    cancelAnimationFrame(frame);
    const plan = render(true);
    if (plan) wallTransparency.flip(oldFaces,wallTransparency.faces(nodes),plan);
  } else schedule();
}
function changeWallSetting(key, value) {
  applyWallSettings({ ...wallAppearance, [key]: value });
  wallSettings?.set(key, value);
}
$('light').onchange = () => changeWallSetting('wallLight', $('light').value);
$('wall-windows').onchange = () => changeWallSetting('wallWindows', $('wall-windows').valueAsNumber);
$('wall-lighting').onchange = () => changeWallSetting('wallLighting', $('wall-lighting').value);
$('poster-tint').onchange = () => changeWallSetting('posterTint', $('poster-tint').checked);
for (const [id,key] of [['wall-brightness','wallBrightness'],['poster-tint-strength','posterTintStrength']]) {
  const control = $(id);
  control.oninput = () => paintWallLevels($('wall-lighting').value,$('wall-brightness').valueAsNumber,
    $('poster-tint').checked,$('poster-tint-strength').valueAsNumber);
  control.onchange = () => changeWallSetting(key,control.valueAsNumber);
}
$('edges').onchange = () => changeWallSetting('collectionEdges', $('edges').checked);
$('tilt').onchange = () => changeWallSetting('collectionTilt', $('tilt').checked);
applyWallSettings(defaultWallSettings);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && homeDirectory.close(true)) { event.preventDefault(); return; }
  if (event.key === 'Escape' && closePosterTools(true)) { event.preventDefault(); return; }
  if (event.key === 'Escape' && songActions.closeMenu(true)) { event.preventDefault(); return; }
  if (event.key === 'Escape' && collectionList.close({ restoreFocus: true })) { event.preventDefault(); }
  else if (event.key === 'Escape' && sourceSearch.open) { sourceSearch.close(); $('search-button').focus(); }
  else if (event.key === '/' && !event.isComposing && !event.ctrlKey && !event.altKey && !event.metaKey &&
    !event.target.closest?.('input,textarea,[contenteditable]') && !document.querySelector('dialog[open]') &&
    !$('seam-content').hidden && !homeRailHidden && !homeDirectory.active && $('mono-lattice').hidden) {
    event.preventDefault(); sourceSearch.show();
  }
  else if (event.key === 'Escape' && focused) { focusPoster(null); }
});
const transportSource = () => playback.currentPath || restoredPlayback?.source;
function currentCard() {
  const path = playbackPath(transportSource());
  if (!path) return null;
  return cards.find(card => card.kind === 'track' && playbackPath(card.raw?.path) === path)
    ?? (activeMetadata ? trackCard(activeMetadata) : null);
}
function updateTransport() {
  const card = currentCard(), path = transportSource();
  const fallback = typeof path === 'string' ? path.split(/[\\/]/).at(-1)?.replace(/\.[a-z0-9]+$/i, '') : '';
  transport.update({ title: card?.title || fallback || '', isPlaying: playback.isPlaying,
    canPlay: Boolean(player && path),
    canPrevious: transportQueue.canStep('previous',path), canNext: transportQueue.canStep('next',path),
    canOpenTitle: Boolean(shellLyricsAvailable && path),
    previousTitle: "", nextTitle: "", ...transportQueue.neighbors(path) });
  const actions = [];
  if (transportQueue.can('setPlaybackMode')) {
    const mode = transportQueue.mode;
    const label = { shuffle: '随机播放', repeat: '列表循环', fixed: '单曲循环', once: '单次播放', order: '顺序播放' }[mode] || '切换播放模式';
    actions.push({ id: 'mode', label, icon: mode === 'shuffle' ? 'shuffle' : mode === 'fixed' ? 'repeatOne' : 'repeat',
      run: () => transportQueue.cycleMode(), slot: true });
  }
  const like = songActions.favoriteAction(card);
  if (like) actions.push({ id: 'favorite', label: like.selected ? '从喜欢中移除' : '添加到喜欢', icon: 'like', active: like.selected, run: like.run });
  const playlist = songActions.playlistAction(card, $('transport'));
  if (playlist) actions.push({ id: 'playlist', label: '收藏到歌单', icon: 'star', run: playlist });
  if (transportVolume.available) actions.unshift({ id:'volume', label:'音量', icon:'volume', leading:true, run: transportVolume.open });
  transport.setActions(actions);
}
function refreshActiveMetadata() {
  const path = playbackPath(playback.currentPath);
  if (path === activeMetadataPath) return;
  activeMetadataPath = path; activeMetadata = null; restoredPlayback = null;
  const epoch = ++activeMetadataEpoch;
  if (!Object.hasOwn(player?.descriptor?.methods ?? {}, 'readCurrent')) return;
  void player.call('readCurrent', {}).then(value => {
    if (stopped || epoch !== activeMetadataEpoch || !value?.source
      || (path && playbackPath(value.source) !== path && playbackPath(value.track?.path) !== path)) return;
    if (!path) restoredPlayback = value;
    if (value.track) activeMetadata = { ...value.track, path: value.track.path || value.source };
    updateTransport();
    paintClock();
  }).catch(() => {});
}
let localLyrics, stopCurrentLyrics, stopLibrary;
async function readLatticeLyrics(card) {
  if (!client || !card.raw?.path || stopped) return [];
  const { path, lyrics, associatedLyrics } = card.raw;
  const active = client.currentTrack();
  const current = playbackPath(active?.path) === playbackPath(path) ? active : undefined;
  const bundle = [current?.associatedLyrics, current?.lyrics, associatedLyrics, lyrics]
    .find(value => value?.lyrics?.some(variant => variant?.content?.trim()));
  const variants = bundle?.lyrics?.filter(line => line?.content?.trim()) ?? [];
  const variant = variants.find(line => line.format === bundle.defaultFormat) ?? variants[0];
  if (!variant) return []; // Mono's playback providers will push lyrics when ready.
  localLyrics ??= acquire('mono.local-lyrics-host-service', foliaDirectory).catch(() => {
    localLyrics = undefined;
    return null;
  });
  const service = await localLyrics;
  return service && !stopped ? service.call('parseLyrics', {content: variant.content, format: variant.format}) : [];
}
let pendingSeek;
function paintClock() {
  const loaded = Boolean(playbackPath(playback.currentPath));
  const total = Number(loaded ? playback.duration : restoredPlayback?.track?.duration);
  const duration = Number.isFinite(total) && total > 0 ? total : 0;
  const anchor = loaded ? playback.position : restoredPlayback?.position;
  const playing = loaded && playback.isPlaying;
  const position = Math.min(duration || Infinity, (Number(anchor) || 0) + (playing ? (performance.now() - clockAt) * (Number(playback.speed) || 1) / 1000 : 0));
  const seek = $('seek'), source = playbackPath(transportSource());
  seek.max = String(duration || 1);
  seek.disabled = !source || !duration || !Object.hasOwn(player?.descriptor?.methods ?? {}, 'seek');
  const queued = pendingSeek?.source === source ? pendingSeek.seconds : undefined;
  const shown = !seek.disabled && transport.seeking ? Number(seek.value) : (queued ?? position);
  $('position').textContent = formatTransportTime(shown);
  $('duration').textContent = formatTransportTime(duration);
  if (!transport.seeking) seek.value = String(Math.min(duration, shown));
  transport.paintProgress();
  lattice.paintClock({position: loaded ? position : 0, duration: loaded ? duration : 0, playing});
}
function updatePlayback(state) {
  const priorPath = playback.currentPath;
  playback = state || playback; transportVolume.observe(state); clockAt = performance.now(); lattice.refresh();
  if (priorPath !== playback.currentPath) schedule();
  refreshActiveMetadata();
  syncAllSongActions();
  followRecentPlayback();
  clearInterval(clock); if (playback.isPlaying) clock = setInterval(paintClock, 250); paintClock();
}
async function command(method, args = {}) {
  if (!player || stopped) return;
  try { await player.call(method, args); } catch (error) { if (!stopped) report(error); }
}
$('refresh').onclick = () => { homeIndex = null; void loadPage({ reset: false }); };
let steppingQueue = false, queuedDirection;
async function stepQueue(method) {
  if (stopped || !transportQueue.canStep(method,transportSource())) return;
  // Keep at most the latest click while Mono is switching tracks.
  if (steppingQueue) { queuedDirection = method; return; }
  steppingQueue = true;
  try { await queue.call(method, {}, {timeoutMs:30000}); }
  catch (error) {
    if (stopped) return;
    const label = method === 'previous' ? '无法切到上一首' : '无法切到下一首';
    if (error?.code === 'SERVICE_UNAVAILABLE') {
      void transportQueue.refresh();
      reportAction(Error('Mono 未能切歌，请检查队列里的文件或音源是否可用。'),label);
    } else reportAction(error,label);
  } finally {
    steppingQueue = false;
    const nextStep = queuedDirection;
    queuedDirection = undefined;
    if (!stopped && nextStep) void stepQueue(nextStep);
  }
}
$('previous').onclick = () => void stepQueue('previous');
$('next').onclick = () => void stepQueue('next');
$('pause').onclick = () => void command(playback.isPlaying ? 'pause' : 'resume');
$('seek').onchange = async () => {
  const seek = $('seek'), source = playbackPath(transportSource()), seconds = Number(seek.value);
  if (stopped || seek.disabled || !source || !Number.isFinite(seconds)) return;
  const request = pendingSeek = { source, seconds };
  const previous = playback;
  paintClock();
  try {
    await player.call('seek', { seconds });
    if (pendingSeek !== request || playbackPath(transportSource()) !== source) return;
    if (!playbackPath(playback.currentPath) && restoredPlayback) {
      restoredPlayback = { ...restoredPlayback, position:seconds };
    } else if (previous === playback) {
      playback = { ...playback, position:seconds }; clockAt = performance.now();
    }
  } catch (error) {
    if (!stopped && pendingSeek === request) reportAction(error,'无法调整播放进度');
  } finally {
    if (pendingSeek === request) { pendingSeek = undefined; if (!stopped) paintClock(); }
  }
};
function favoriteReader() {
  favoritesService ??= acquire('mono.favorite-host-service', notificationDirectory).catch(error => {
    favoritesService = undefined;
    throw error;
  });
  return favoritesService;
}
function playlistReader() {
  playlistRequest ??= acquire('mono.playlist-host-service', notificationDirectory).then(handle => {
    playlistService = handle;
    songActions.setPlaylist(handle);
    return handle;
  }).catch(error => { playlistRequest = undefined; throw error; });
  return playlistRequest;
}
export function previewSettings(values) {
  wallSettings?.preview(values);
}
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
export function dispose() {
  if (stopped) return;
  stopped = true; homeDirectory.close(); playlistSource.leave(); lattice.dispose(); monoSettings?.dispose(); wallSettings?.dispose(); cancelRailFlip(); observer.disconnect(); camera.dispose(); foliaHome.dispose(); transport.dispose(); sourceSearch.dispose(); wallTransparency.dispose(); transportVolume.dispose(); transportQueue.dispose(); songActions.dispose(); wallWave.cancel(); coverFlight.dispose(); reflow.dispose(); cancelAnimationFrame(frame); clearInterval(clock); clearTimeout(reloadTimer);
  pageCall?.abort(); stopCurrentLyrics?.(); stopLibrary?.();
  clearTimeout(coverExpiry); clearTimeout(coverRetryTimer);
  cancelAnimationFrame(artworkFrame); visibleArtwork.disconnect();
  retirements.length = 0; leases.clear();
  for (const link of links) void link.close().catch(() => {});
  for (const handle of handles) void handle.close().catch(() => {});
  client?.close();
}
async function start() {
  updateNavigation(); paintClock();
  try {
    client = foliaClient;
    if (stopped) { client.close(); return; }
    stopCurrentLyrics = client.watchCurrentLyrics(() => lattice.refreshLyrics());
    stopLibrary = client.watchLibrary(() => {
      lattice.update(transportQueue.snapshot, resolveQueueTrack);
      updateTransport();
    });
    // Folia 0.7.25 App.tsx fades the mounted Home above the visualizer in both directions.
    const homeFade = { kind:'home-fade', durationMs:250 };
    void client.request('page.lyrics.transition.register', { open:homeFade, close:homeFade }).catch(() => {});
    monoSettings = connectMonoSettings($('look'), client, openBravaisSettings, report, lattice.settingsButton);
    wallSettings = connectWallSettings(client, applyWallSettings, error => reportAction(error, '保存设置失败'));
    schedule();
    const directory = foliaDirectory;
    notificationDirectory = directory;
    void acquire('mono.plugin-manager.web.service',directory).then(handle => {
      if (stopped || !handle.descriptor.methods.open) return;
      managerEntry.onclick = async () => {
        if (stopped || managerEntry.disabled) return;
        managerEntry.disabled = true;
        try { await handle.call('open',{}); }
        catch (error) { reportAction(error,'无法打开插件管理'); }
        finally { managerEntry.disabled = false; }
      };
      managerEntry.hidden = false;
    }).catch(() => {});
    library = await acquire('mono.library-host-service', directory);
    void subscribe(library, 'changed', () => {
      homeIndex = null; queueRefresh();
      if (homeDirectory.waitingForRemoval) {
        void library.call('directories', {}).then(roots => homeDirectory.refreshRemoved(roots)).catch(() => {});
      }
    }).catch(() => {});
    void subscribe(library, 'recentChanged', () => {
      if (selected.kind !== 'recent' || navigationPending) return;
      recentReloadPage = selected;
      queueRefresh();
    }).catch(() => {});
    foliaHome.setImportAvailable(Boolean(client.canSelectFolder && library.descriptor.methods.startScan));
    homeDirectory.setRemovalAvailable(Boolean(library.descriptor.methods.removeFolders));
    void client.request('page.lyrics.available', {}).then(available => {
      shellLyricsAvailable = available === true; syncAllSongActions();
    }).catch(() => {});
    void acquire('mono.audio-output-host-service', directory).then(handle => {
      if (!stopped) { transportVolume.attach(handle); updateTransport(); }
    }).catch(() => {});
    void acquire('mono.playback-queue-host-service', directory).then(handle => {
      queue = handle; songActions.setQueue(handle, { read: false }); transportQueue.setQueue(handle); updateAlbum(); updateTransport();
      void subscribe(handle, 'queue', value => transportQueue.changed(value)).catch(() => {});
    }).catch(() => {});
    void favoriteReader().then(handle => {
      songActions.setFavorite(handle);
      void subscribe(handle, 'favoritesChanged', () => {
        void songActions.refreshFavorites();
        if (selected.kind === 'favorites' || selected.kind === 'playlists') queueRefresh();
      }).catch(() => {});
    }).catch(() => {});
    void playlistReader().catch(() => {});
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
