// Folia BravaisSeamPoster composition, adapted to Mono's local library data (AGPL-3.0).
import { resolvePosterComposition, posterShapeClipPath, risePosterPoints, BRAVAIS_POSTER_SHAPE_RISE }
  from './upstream/library/suites/bravais/bravaisPosterComposition.ts';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
export function titleWords(title) {
  const parts = [...segmenter.segment(title)];
  const words = parts.filter(part => part.isWordLike);
  const hero = words.length > 1 ? words.reduce((a,b) => [...a.segment].length >= [...b.segment].length ? a : b) : null;
  return parts.map(part => ({ text: part.segment, hero: part === hero }));
}
export function localArtistCards(songs) {
  const albums = new Map();
  for (const song of songs) {
    const name = typeof song.raw?.album === 'string' ? song.raw.album.trim() : '';
    if (!name) continue;
    const existing = albums.get(name);
    if (existing) {
      existing.count++;
      if (!existing.artwork && song.artwork) Object.assign(existing, { artwork: song.artwork, artId: song.artId, coverVersion: song.coverVersion });
    } else albums.set(name, { kind: 'album', key: name, title: name, subtitle: '专辑', count: 1,
      artwork: song.artwork, artId: song.artId, coverVersion: song.coverVersion });
  }
  // There is no artist popularity endpoint in Mono: retain the local track order, never invent popularity.
  return [...songs, ...albums.values()];
}
const node = (tag, cls, text) => {
  const element = document.createElement(tag);
  element.className = cls;
  if (text) element.textContent = text;
  return element;
};
export function mountArtistPoster(root, { back, filter, play, enqueue, playSong }) {
  root.innerHTML = '<div class="bravais-poster-ground" aria-hidden="true">' +
    '<div class="bravais-poster-backdrop" id="artist-backdrop"><img alt=""></div>' +
    '<div class="bravais-poster-shape-ghost"></div><div class="bravais-poster-shape"><div class="bravais-poster-portrait" id="artist-portrait"><img alt=""></div></div>' +
    '<svg class="bravais-poster-shape-edge" preserveAspectRatio="none"><polygon/></svg><div class="bravais-poster-shape-ring"></div>' +
    '<div class="bravais-poster-grain"></div><i class="bravais-poster-through is-0"></i><i class="bravais-poster-through is-1"></i>' +
    '<div class="bravais-poster-corners"><i class="is-tl"></i><i class="is-tr"></i><i class="is-bl"></i><i class="is-br"></i></div>' +
    '<div class="bravais-poster-hatch"><i></i><i></i></div><div class="bravais-poster-dots">· · ·</div><div class="artist-scraps"></div></div>' +
    '<div class="bravais-poster-ui"><div class="bravais-poster-top"><div class="bravais-seam-crumbs"><button class="bravais-seam-back" aria-label="返回艺人墙">‹</button><span>书库 › 艺人</span></div>' +
    '<button class="bravais-poster-filter">过滤当前页</button></div><div class="bravais-poster-title"><span class="bravais-poster-kicker">艺人</span><h2 class="bravais-poster-name"></h2></div>' +
    '<div class="bravais-poster-bottom"><div class="bravais-poster-meta"></div><ol class="bravais-poster-songs" aria-label="本地歌曲"></ol>' +
    '<div class="bravais-poster-actions"><button class="bravais-poster-button is-primary">▷ 播放全部</button><button class="bravais-poster-button">＋ 加入队列</button></div></div></div>';
  const q = selector => root.querySelector(selector);
  q('.bravais-seam-back').onclick = back;
  q('.bravais-poster-filter').onclick = filter;
  const [playButton, enqueueButton] = root.querySelectorAll('.bravais-poster-button');
  playButton.onclick = play; enqueueButton.onclick = enqueue;
  let current, signature;
  return { update(page, cards, loading, canPlay) {
    const songs = cards.filter(card => card.kind === 'track');
    const albums = cards.length - songs.length;
    q('.bravais-poster-meta').textContent = loading ? '正在读取曲库…' : songs.length + ' 首 · ' + albums + ' 张专辑';
    playButton.disabled = enqueueButton.disabled = !canPlay;
    if (page !== current) {
      current = page; signature = undefined;
      const name = q('.bravais-poster-name');
      name.textContent = name.dataset.text = page.title;
      const columns = [...page.title].reduce((total, ch) => total + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch) ? 1.02 : .62), 0);
      root.style.setProperty('--bravais-poster-name-columns', Math.max(2, columns));
      const composition = resolvePosterComposition('artist:' + page.key), shape = composition.shape;
      q('.bravais-poster-shape').style.clipPath = q('.bravais-poster-shape-ghost').style.clipPath = posterShapeClipPath(shape);
      q('.bravais-poster-shape-ghost').style.transform = 'translate(' + composition.ghost.x + 'px,' + composition.ghost.y + 'px)';
      const edge = q('.bravais-poster-shape-edge'), ring = q('.bravais-poster-shape-ring');
      edge.style.display = shape.kind === 'polygon' ? '' : 'none';
      ring.style.display = shape.kind === 'polygon' ? 'none' : '';
      if (shape.kind === 'polygon') {
        edge.setAttribute('viewBox', '0 -' + BRAVAIS_POSTER_SHAPE_RISE + ' 100 ' + (100 + BRAVAIS_POSTER_SHAPE_RISE));
        edge.querySelector('polygon').setAttribute('points', risePosterPoints(shape.points).map(pair => pair.join(',')).join(' '));
      } else { ring.style.left = shape.cx + '%'; ring.style.top = shape.cy + '%'; }
      composition.through.forEach(({y,deg}, index) => Object.assign(q('.bravais-poster-through.is-' + index).style, { top: y + '%', transform: 'rotate(' + deg + 'deg)' }));
      q('.bravais-poster-hatch').dataset.side = composition.hatch.side;
      q('.bravais-poster-hatch').style.top = composition.hatch.y + '%';
      Object.assign(q('.bravais-poster-dots').style, {left: composition.dots.x + '%', top: composition.dots.y + '%'});
      root.querySelectorAll('img').forEach(img => img.removeAttribute('src'));
    }
    const top = songs.slice(0,3);
    const next = JSON.stringify(top.map(({ id,title,subtitle }) => [id,title,subtitle]));
    if (next === signature) return;
    signature = next;
    q('.bravais-poster-songs').replaceChildren(...top.map((song,index) => {
      const li = node('li',''), button = node('button','bravais-poster-song'), title = node('span','bravais-poster-song-title');
      button.type = 'button'; button.setAttribute('aria-label', song.title);
      button.onclick = () => playSong(song);
      title.append(...titleWords(song.title).map(word => node('span', word.hero ? 'is-hero' : '', word.text)));
      button.append(node('span','bravais-poster-song-index',String(index+1).padStart(2,'0')), title);
      li.append(button); return li;
    }));
    const used = new Set(), composition = resolvePosterComposition('artist:' + page.key);
    const scraps = top.flatMap(song => {
      const hero = titleWords(song.title).find(word => word.hero)?.text;
      const text = [hero,[...song.title].slice(0,2).join('')].find(candidate => candidate && !used.has(candidate));
      if (!text) return [];
      used.add(text); return [text];
    }).slice(0,2);
    q('.artist-scraps').replaceChildren(...scraps.map((text,index) => {
      const scrap = composition.scraps[index], el = node('span','bravais-poster-scrap',text);
      Object.assign(el.style, {left:scrap.x+'%',top:scrap.y+'%',fontSize:'min('+Math.round(scrap.size*8.75)+'px,'+scrap.size+'cqh)',
        transform:'rotate('+scrap.deg+'deg)',opacity:scrap.opacity});
      return el;
    }));
  }};
}
