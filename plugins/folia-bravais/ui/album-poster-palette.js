const PAPER = '#efe9dc', INK = '#141210';
const rgb = value => [1,3,5].map(index => parseInt(value.slice(index,index+2),16));
const mix = (a,b,t) => '#' + rgb(a).map((v,i) => Math.round(v*(1-t)+rgb(b)[i]*t).toString(16).padStart(2,'0')).join('');
const score = value => {
  const [r,g,b] = rgb(value), max = Math.max(r,g,b), min = Math.min(r,g,b);
  return { chroma: (max-min)/255, luma: (.213*r+.715*g+.072*b)/255 };
};
export function albumPosterPalette(values) {
  const colors = (Array.isArray(values) ? values : []).filter(value => /^#[0-9a-f]{6}$/i.test(value));
  if (!colors.length) return null;
  const accentSource = [...colors].sort((a,b) => {
    const impact = value => { const {chroma,luma} = score(value); return chroma * (1 - Math.abs(luma-.56)); };
    return impact(b) - impact(a);
  })[0];
  const darkest = [...colors].sort((a,b) => score(a).luma - score(b).luma)[0];
  const block = mix(mix('#303447', darkest, .32), INK, .11);
  const accent = mix(accentSource, score(accentSource).luma < .45 ? PAPER : INK, .18);
  const title = mix(PAPER, accentSource, .12);
  return { paper: mix(PAPER, colors[0], .055), ink: INK, block, accent, title,
    'extrude-1':mix(title,block,.25), 'extrude-2':mix(title,block,.45),
    'extrude-3':mix(title,block,.65), 'extrude-4':mix(block,INK,.3) };
}
// Artist poster ramp from Folia's bravaisPosterPalette/temperaPalette (AGPL-3.0).
export function artistPosterPalette(values) {
  const colors = (Array.isArray(values) ? values : []).filter(value => /^#[0-9a-f]{6}$/i.test(value));
  if (colors.length < 2) return null;
  const paper = '#2b2b2e', ink = '#f4f4f4';
  const theme = [colors[0], colors[1], ink, ink];
  const luma = c => score(c).luma;
  const matchLuminance = (color, target) => {
    if (luma(color) * 255 <= .5) return target;
    const gain = luma(target) / luma(color);
    const adjusted = '#' + rgb(color).map(x => Math.round(Math.min(255, x * gain)).toString(16).padStart(2,'0')).join('');
    return Math.abs(luma(adjusted) - luma(target)) * 255 > 1.5 ? target : adjusted;
  };
  const hues = colors.slice(0,4).map((color,i) => mix(color,theme[i],.32)).sort((a,b) => luma(a)-luma(b));
  const [tone1,tone2,tone3] = [.12,.30,.52].map((stop,i) => {
    const rung = mix(paper,ink,stop);
    return matchLuminance(mix(rung,hues[i % hues.length],.78),rung);
  });
  return { ground:tone2, 'ground-deep':mix(tone1,tone2,.4), edge:mix(paper,tone1,.5),
    'shape-fill':mix(paper,tone1,.3), ghost:tone1, scrap:tone3, 'wall-tint':tone3,
    'extrude-1':tone3, 'extrude-2':mix(tone2,tone3,.5), 'extrude-3':tone2, 'extrude-4':tone1 };
}
export function artistPosterSamples(cards) {
  const samples = [], seen = new Set(), albums = new Set();
  for (const kind of ['track','album']) for (const card of cards) {
    if (card.kind !== kind || !card.artwork || seen.has(card.artwork)) continue;
    const album = kind === 'track' ? card.raw?.album?.trim() : card.title;
    if (album && albums.has(album)) continue;
    samples.push(card); seen.add(card.artwork);
    if (album) albums.add(album);
    if (samples.length === 3) return samples;
  }
  return samples;
}
export const interleaveArtistColors = perCover => [0,1].flatMap(rank => perCover.map(colors => colors?.[rank]).filter(Boolean));
export function readAlbumPosterSample(image) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, 48, 48);
    return btoa(String.fromCharCode(...context.getImageData(0,0,48,48).data));
  } catch { return null; }
}
