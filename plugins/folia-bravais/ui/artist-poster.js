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
export function mountArtistPoster(root, { back, library, filter, play, enqueue, playSong, list }) {
  root.innerHTML = '<div class="bravais-poster-ground" aria-hidden="true">' +
    '<div class="bravais-poster-backdrop" id="artist-backdrop"><img alt=""></div>' +
    '<div class="bravais-poster-shape-ghost"></div><div class="bravais-poster-shape"><div class="bravais-poster-portrait" id="artist-portrait"><img alt="" crossorigin="anonymous"></div></div>' +
    '<svg class="bravais-poster-shape-edge" preserveAspectRatio="none"><polygon/></svg><div class="bravais-poster-shape-ring"></div>' +
    '<div class="bravais-poster-grain"></div><i class="bravais-poster-through is-0"></i><i class="bravais-poster-through is-1"></i>' +
    '<div class="bravais-poster-corners"><i class="is-tl"></i><i class="is-tr"></i><i class="is-bl"></i><i class="is-br"></i></div>' +
    '<div class="bravais-poster-hatch"><i></i><i></i></div><div class="bravais-poster-dots">· · ·</div><div class="artist-scraps"></div></div>' +
    '<div hidden aria-hidden="true"><span id="artist-sample-0"><img alt="" crossorigin="anonymous"></span><span id="artist-sample-1"><img alt="" crossorigin="anonymous"></span><span id="artist-sample-2"><img alt="" crossorigin="anonymous"></span></div><div class="bravais-poster-ui"><div class="bravais-poster-top"><div class="bravais-seam-crumbs"><button type="button" class="bravais-seam-back" aria-label="返回" title="返回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><button type="button" id="artist-library">书库</button><span aria-hidden="true">›</span><span id="artist-crumb" aria-current="page"></span></div>' +
    '<button type="button" class="bravais-poster-filter"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M7 12h10m-7 5h4"/></svg>过滤专辑</button></div><div class="bravais-poster-title"><span class="bravais-poster-kicker" aria-hidden="true">歌手</span><h2 class="bravais-poster-name"></h2></div>' +
    '<div class="bravais-poster-bottom"><div class="artist-local"></div><div class="bravais-poster-meta"></div><ol class="bravais-poster-songs" aria-label="本地歌曲"></ol>' +
    '<div class="bravais-poster-actions"><button id="artist-play" type="button" class="bravais-poster-button is-primary" title="按本地曲库顺序播放该歌手歌曲"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 5 12 7-12 7Z"/></svg>播放热门</button>' +
    '<button id="artist-enqueue" type="button" class="bravais-poster-button" title="按本地曲库顺序将该歌手歌曲加入队列"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h8m6-3v6m-3-3h6"/></svg>热门歌曲加入队列</button></div>' +
    '<div class="artist-tools"><button id="artist-list" type="button" class="bravais-poster-button" aria-label="歌曲列表" title="歌曲列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg></button>' +
    '<div id="artist-tools-menu"><button type="button" id="artist-more" class="bravais-poster-button" aria-label="更多歌手操作" aria-expanded="false" aria-controls="artist-more-menu" title="更多歌手操作"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg></button>' +
    '<div id="artist-more-menu" hidden><button id="artist-fold" type="button">折叠信息条</button></div></div></div></div></div>';
  const q = selector => root.querySelector(selector);
  q('.bravais-seam-back').onclick = back;
  q('#artist-library').onclick = library;
  q('.bravais-poster-filter').onclick = filter;
  const playButton = q('#artist-play'), enqueueButton = q('#artist-enqueue');
  playButton.onclick = play; enqueueButton.onclick = enqueue;
  q('#artist-list').onclick = () => list(q('#artist-list'));
  const title = q('.bravais-poster-title'), name = q('.bravais-poster-name'), kicker = q('.bravais-poster-kicker');
  const fitName = () => {
    if (!title.clientWidth) return;
    name.style.removeProperty('--bravais-poster-name-fit');
    const style = getComputedStyle(title);
    const room = title.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      - kicker.offsetWidth - (parseFloat(style.columnGap) || 0) - parseFloat(getComputedStyle(name).fontSize) * .1;
    if (room > 0 && name.scrollWidth > room) name.style.setProperty('--bravais-poster-name-fit', (room / name.scrollWidth).toFixed(4));
  };
  new ResizeObserver(fitName).observe(title);
  void document.fonts?.ready.then(fitName);
  let current, signature;
  return { update(page, cards, loading, canEnqueue) {
    const songs = cards.filter(card => card.kind === 'track');
    const albums = cards.length - songs.length;
    const stats = loading ? '正在读取曲库…' : songs.length + ' 首歌 · ' + albums + ' 张专辑';
    q('.bravais-poster-meta').textContent = stats;
    playButton.disabled = loading || !songs.length;
    enqueueButton.disabled = playButton.disabled || !canEnqueue;
    q('#artist-list').disabled = !songs.length;
    if (page !== current) {
      current = page; signature = undefined;
      q('#artist-crumb').textContent = page.title;
      q('.artist-local').textContent = '本地歌手：' + page.title;
      name.textContent = name.dataset.text = page.title;
      const columns = [...page.title].reduce((total, ch) => total + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch) ? 1.02 : .62), 0);
      root.style.setProperty('--bravais-poster-name-columns', Math.max(2, columns));
      fitName();
      const composition = resolvePosterComposition('artist:' + page.key), shape = composition.shape;
      q('.bravais-poster-shape').style.clipPath = q('.bravais-poster-shape-ghost').style.clipPath = posterShapeClipPath(shape);
      q('.bravais-poster-shape-ghost').style.transform = 'translate(' + composition.ghost.x + 'px,' + composition.ghost.y + 'px)';
      const edge = q('.bravais-poster-shape-edge'), ring = q('.bravais-poster-shape-ring');
      edge.style.display = shape.kind === 'polygon' ? '' : 'none';
      ring.style.display = shape.kind === 'polygon' ? 'none' : '';
      if (shape.kind === 'polygon') {
        edge.setAttribute('viewBox', '0 -' + BRAVAIS_POSTER_SHAPE_RISE + ' 100 ' + (100 + BRAVAIS_POSTER_SHAPE_RISE));
        edge.querySelector('polygon').setAttribute('points', risePosterPoints(shape.points).map(pair => pair.join(',')).join(' '));
      } else { ring.style.left = shape.cx + '%'; ring.style.top = shape.cy + 'cqh'; }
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
