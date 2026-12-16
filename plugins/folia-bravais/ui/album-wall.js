// Adapted from Folia's bravaisAlbumWall.ts and bravaisCoverFlight.ts (AGPL-3.0).
import { BLOCK_COLS, BLOCK_ROWS } from './upstream/components/wall/blockTemplates.ts';
import { getPitch } from './upstream/components/wall/layout.ts';
import { BRAVAIS_METRICS } from './upstream/library/suites/bravais/bravaisConstants.ts';
import { createRandom, hashPosterSeed } from './upstream/library/suites/bravais/bravaisPosterComposition.ts';

const pitch = getPitch(BRAVAIS_METRICS);
const blockW = BLOCK_COLS * pitch, blockH = BLOCK_ROWS * pitch;
const mosaicSize = Math.max(blockW, blockH);
const fallbackSpots = [
  { x: .5, y: .5 }, { x: .35, y: .4 }, { x: .65, y: .6 }, { x: .4, y: .65 }, { x: .6, y: .35 },
];
const identity = card => {
  const url = card?.artwork?.trim?.();
  if (!url) return '';
  // Mono local cover references are already canonical and can have meaningful URL queries.
  if (!/^https?:/i.test(url)) return url;
  let parsed; try { parsed = new URL(url); } catch { return url; }
  const domain = parsed.hostname.toLowerCase();
  if (/(^|\.)music\.126\.net$/.test(domain)) return 'netease:' + parsed.pathname;
  if (/(^|\.)kugou\.com$/.test(domain)) return 'kugou:' + parsed.pathname.replace(/\/(?:\d{2,4})\//, '/*/');
  if (/(^|\.)kuwo\.cn$/.test(domain)) return 'kuwo:' + parsed.pathname.replace(/\/(?:\d{2,4})\//, '/*/');
  if (/(^|\.)qq\.com$/.test(domain)) return 'qq:' + parsed.pathname.replace(/_\d+(?=\.(?:jpg|png|webp)$)/i, '');
  return parsed.origin + parsed.pathname;
};
export function findCoverSpots(pixels, side, count = 6) {
  const lum = new Float32Array(side * side);
  for (let i = 0; i < lum.length; i++) lum[i] = .2126 * pixels[i * 4] + .7152 * pixels[i * 4 + 1] + .0722 * pixels[i * 4 + 2];
  const energy = new Float32Array(lum.length);
  for (let y = 1; y < side - 1; y++) for (let x = 1; x < side - 1; x++) {
    const i = y * side + x;
    energy[i] = Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + side] - lum[i - side]);
  }
  const size = Math.max(4, Math.round(side / 5)), step = Math.max(2, Math.round(size / 2));
  const candidates = [];
  for (let top = 0; top + size <= side; top += step) for (let left = 0; left + size <= side; left += step) {
    let score = 0;
    for (let y = top; y < top + size; y++) for (let x = left; x < left + size; x++) score += energy[y * side + x];
    candidates.push({ x: (left + size / 2) / side, y: (top + size / 2) / side, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  const spots = [], gap = size / side;
  for (const candidate of candidates) {
    if (candidate.score <= 0) break;
    if (spots.some(spot => Math.max(Math.abs(spot.x - candidate.x), Math.abs(spot.y - candidate.y)) < gap)) continue;
    spots.push({ x: candidate.x, y: candidate.y });
    if (spots.length >= count) break;
  }
  return spots.length ? spots : fallbackSpots.slice(0, count);
}

export function mosaicPlacement(rect, block) {
  return {
    size: mosaicSize,
    x: block.column * blockW + (blockW - mosaicSize) / 2 - rect.x,
    y: block.row * blockH + (blockH - mosaicSize) / 2 - rect.y,
  };
}
export function shardPlacement(spots, seed, rect) {
  const random = createRandom(hashPosterSeed('shard:' + seed));
  const list = spots?.length ? spots : fallbackSpots;
  const spot = list[Math.floor(random() * list.length) % list.length];
  const size = Math.max(rect.width, rect.height) * (2 + 1.5 * random());
  const clamp = (value, extent) => Math.min(0, Math.max(extent - size, value));
  return { size, x: clamp(rect.width / 2 - spot.x * size, rect.width), y: clamp(rect.height / 2 - spot.y * size, rect.height) };
}

export function createAlbumWall() {
  const tiles = new WeakMap(), spots = new Map();
  let tracks, album, owners = new Map();
  function setTracks(cards, albumCard) {
    if (cards === tracks && albumCard === album) return;
    tracks = cards; album = albumCard; owners = new Map();
    const albumIdentity = identity(album), coverKeys = new Set(cards.map(identity).filter(Boolean));
    const single = coverKeys.size === 0 || (coverKeys.size === 1 && (!albumIdentity || coverKeys.has(albumIdentity)));
    const lead = albumIdentity ? album : cards.find(card => identity(card));
    const seen = new Map();
    for (const card of cards) {
      const cover = identity(card);
      if (single && lead) owners.set(card, { mode: 'mosaic', source: lead });
      else if (!cover && lead) owners.set(card, { mode: 'shard', source: lead });
      else if (cover) {
        const source = seen.get(cover);
        if (source) owners.set(card, { mode: 'shard', source });
        else { seen.set(cover, card); if (cover === albumIdentity) owners.set(card, { mode: null, source: album }); }
      }
    }
  }
  function clear(tile) {
    const item = tiles.get(tile);
    if (!item) return;
    item.layer.before(item.img);
    item.layer.remove();
    item.img.removeEventListener('load', item.onLoad);
    tiles.delete(tile);
  }
  function paint(item, rect) {
    const { layer, cell, seed, spotList } = item;
    const p = layer.dataset.albumArt === 'mosaic' ? mosaicPlacement(rect, cell) : shardPlacement(spotList, seed, rect);
    if (item.paint && item.paint.size === p.size && item.paint.x === p.x && item.paint.y === p.y) return;
    item.paint = p;
    layer.style.setProperty('--album-art-size', p.size + 'px');
    layer.style.setProperty('--album-art-x', p.x + 'px');
    layer.style.setProperty('--album-art-y', p.y + 'px');
  }
  function decorate(tile, cell, drawn = cell) {
    const art = owners.get(cell.card);
    if (!art?.mode) { clear(tile); return; }
    let item = tiles.get(tile);
    if (!item) {
      const img = tile.querySelector('img');
      if (!img) return;
      const layer = document.createElement('span');
      layer.className = 'mono-bravais-album-art';
      layer.setAttribute('aria-hidden', 'true');
      img.before(layer); layer.append(img);
      item = { img, layer };
      // Sample only the already loaded cover; opaque sources use Folia's fallback spots.
      item.onLoad = () => {
        if (layer.dataset.albumArt !== 'shard' || !item.key || !img.naturalWidth) return;
        if (!spots.has(item.key)) {
          let list;
          try {
            const side = 50, canvas = document.createElement('canvas');
            canvas.width = canvas.height = side;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, side, side);
            list = findCoverSpots(ctx.getImageData(0, 0, side, side).data, side);
          } catch { list = fallbackSpots; }
          if (spots.size >= 400) spots.delete(spots.keys().next().value);
          spots.set(item.key, list);
        }
        item.spotList = spots.get(item.key);
        if (item.drawn) paint(item, item.drawn);
      };
      img.addEventListener('load', item.onLoad);
      tiles.set(tile, item);
    }
    const spotKey = identity(art.source) + ':' + (art.source.coverVersion ?? '');
    item.layer.dataset.albumArt = art.mode;
    item.cell = cell;
    item.seed = String(cell.card.raw?.path ?? cell.card.id ?? cell.key);
    item.drawn = drawn;
    if (item.key !== spotKey) {
      item.key = spotKey; item.spotList = spots.get(spotKey);
      if (!item.spotList && item.img.complete) item.onLoad();
    }
    paint(item, drawn);
  }
  return {
    setTracks,
    artworkFor(card) { return owners.get(card)?.source ?? card; },
    decorate,
    clear,
    reflow(tile, rect) { const item = tiles.get(tile); if (item) { item.drawn = rect; paint(item, rect); } },
  };
}

// The fixed canvas carries the already loaded pixels across Mono's artwork-lease changes.
// It does not read pixels or open another art request, including for opaque covers.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pixel = (x, y) => 'translate(' + x + 'px,' + y + 'px)';
export function measureCoverQuad(element) {
  if (!element?.isConnected) return null;
  const probes = [[0,0], [100,0], [0,100]].map(([x,y]) => {
    const point = document.createElement('span');
    point.style.cssText = 'position:absolute;width:0;height:0;padding:0;border:0;margin:0;pointer-events:none';
    point.style.left = x + '%'; point.style.top = y + '%';
    element.append(point);
    return point;
  });
  const [a,b,c] = probes.map(point => point.getBoundingClientRect());
  for (const point of probes) point.remove();
  const width = Math.hypot(b.left - a.left, b.top - a.top), height = Math.hypot(c.left - a.left, c.top - a.top);
  if (width < 1 || height < 1) return null;
  return { x: (b.left + c.left) / 2, y: (b.top + c.top) / 2, width, height, angle: Math.atan2(b.top - a.top, b.left - a.left) };
}
const exportPixels = image => {
  if (!image?.naturalWidth) return null;
  const bitmap = document.createElement('canvas'), scale = Math.min(1, 768 / Math.max(image.naturalWidth, image.naturalHeight));
  bitmap.width = Math.max(1, Math.round(image.naturalWidth * scale));
  bitmap.height = Math.max(1, Math.round(image.naturalHeight * scale));
  try { bitmap.getContext('2d').drawImage(image, 0, 0, bitmap.width, bitmap.height); } catch { return null; }
  return bitmap;
};
function posterShadow(element, quad) {
  const style = getComputedStyle(element, '::before');
  const matrix = /^matrix\(([^)]+)\)/.exec(style.transform);
  return { offset: (matrix ? Number(matrix[1].split(',')[4]) || 0 : 0) * (quad.width / (element.offsetWidth || quad.width)),
    color: style.backgroundColor || '#1e1517' };
}
const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const mix = (a,b,t) => a + (b-a)*t;
const noShadow = { offset: 0, color: 'transparent' };

export function createAlbumCoverFlight() {
  let source, backOrigin, backward, running;
  const stop = () => { running?.remove(); running = undefined; };
  const remember = (element, key, slot, shadow = false) => {
    if (reduced()) return null;
    const quad = measureCoverQuad(element), bitmap = exportPixels(element?.querySelector('img'));
    if (!quad || !bitmap) return null;
    return { bitmap, quad, key, slot, at: performance.now(), shadow: shadow ? posterShadow(element, quad) : noShadow };
  };
  function fly(start, find, { reverse = false, valid = () => true } = {}) {
    stop();
    const layer = document.createElement('div');
    layer.className = 'mono-bravais-cover-flight';
    layer.dataset.bravaisCoverFlight = reverse ? 'back' : 'forward';
    layer.setAttribute('aria-hidden', 'true');
    layer.append(start.bitmap); document.body.append(layer);
    let frame, hidden, animation, last = start.quad, endShadow = noShadow, begins, finished = false;
    const flight = { remove };
    running = flight;
    function reveal() {
      if (hidden) hidden.classList.remove('mono-bravais-flight-target');
      hidden = undefined;
    }
    function remove() {
      cancelAnimationFrame(frame); if (animation) { animation.onfinish = null; animation.cancel(); }
      reveal(); layer.remove(); if (running === flight) running = undefined;
    }
    function draw(quad, t, shadow) {
      const lift = Math.sin(Math.PI * t);
      const hard = mix(start.shadow.offset, shadow.offset, t);
      layer.style.width = quad.width + 'px'; layer.style.height = quad.height + 'px';
      layer.style.transform = pixel(quad.x, quad.y) + ' rotate(' + quad.angle + 'rad) scale(' + (1 + lift * .05) + ') translate(-50%,-50%)';
      layer.style.boxShadow = hard + 'px ' + hard + 'px 0 ' + (reverse ? start.shadow.color : shadow.color)
        + ', 0 ' + (lift * 16) + 'px ' + (lift * 30) + 'px rgba(0,0,0,' + (lift * .4) + ')';
    }
    const startAt = performance.now();
    draw(start.quad, 0, noShadow);
    function step(now) {
      if (!valid() || reduced()) { remove(); return; }
      const target = find(), quad = measureCoverQuad(target);
      if (!quad && begins === undefined) {
        if (now - startAt >= 900) remove();
        else frame = requestAnimationFrame(step);
        return;
      }
      if (begins === undefined) begins = now;
      if (quad) {
        last = quad;
        if (!reverse) endShadow = posterShadow(target, quad);
        if (!reverse && hidden !== target) { reveal(); hidden = target; hidden.classList.add('mono-bravais-flight-target'); }
      }
      const elapsed = now - begins, duration = reverse ? 560 : 640;
      const progress = Math.min(1, elapsed / duration), t = ease(progress);
      let turn = last.angle - start.quad.angle;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      // The wall and seam may still move. Read the destination every frame.
      draw({
        x: mix(start.quad.x, last.x, t), y: mix(start.quad.y, last.y, t),
        width: mix(start.quad.width, last.width, t), height: mix(start.quad.height, last.height, t),
        angle: start.quad.angle + turn * t,
      }, t, endShadow);
      const img = target?.querySelector('img');
      const ready = img?.complete && img.naturalWidth > 0;
      if (progress < 1 || (!ready && elapsed < duration + 500)) { frame = requestAnimationFrame(step); return; }
      if (finished) return;
      finished = true; reveal();
      if (reverse && typeof layer.animate === 'function') {
        animation = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' });
        animation.onfinish = remove;
      } else frame = requestAnimationFrame(remove);
    }
    // Hide the destination before the next paint, not one RAF into takeoff.
    if (!reverse) { hidden = find(); hidden?.classList.add('mono-bravais-flight-target'); }
    frame = requestAnimationFrame(step);
  }
  return {
    capture(tile, key, slotKey) { stop(); source = remember(tile, key, slotKey); backOrigin = undefined; backward = undefined; },
    enter(albumCoverEl, key, valid) {
      const start = source; source = undefined;
      if (!start || start.key !== key || performance.now() - start.at > 1500 || reduced()) return;
      backOrigin = { key, slot: start.slot };
      fly(start, () => albumCoverEl, { valid });
    },
    leave(albumCoverEl, key) {
      stop();
      if (backOrigin?.key !== key) return;
      backward = remember(albumCoverEl, key, backOrigin.slot, true);
      backOrigin = undefined;
    },
    restore(findPoster, key, valid) {
      const start = backward; backward = undefined;
      if (start?.key !== key || reduced()) return;
      fly(start, () => findPoster(key, start.slot), { reverse: true, valid });
    },
    dispose() { stop(); source = backOrigin = backward = undefined; },
  };
}