import type { NomandBackgroundTuning } from './folia/types';

type FilterMode = NomandBackgroundTuning['effect'];
const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const dataSvg = (width: number, height: number, content: string) =>
  'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + width
    + '" height="' + height + '">' + content + '</svg>');

function orderedGrid(size: number): number[][] {
  if (size === 1) return [[0]];
  const smaller = orderedGrid(size / 2);
  return [0, 1].flatMap(y => smaller.map(row => [0, 1].flatMap(x =>
    row.map(value => 4 * value + [[0, 2], [3, 1]][y][x]))));
}

export function webEffectGeometry(tuning: NomandBackgroundTuning) {
  const mode: FilterMode = tuning.effect;
  if (mode === 'dithering') {
    const grid = Number(tuning.ditheringType[0]) || 4;
    const dot = Math.max(1, tuning.size);
    const size = grid * dot;
    const image = orderedGrid(grid).map((row, y) => row.map((value, x) => {
      const tone = Math.round(value * 255 / (grid * grid - 1));
      return '<rect x="' + x * dot + '" y="' + y * dot + '" width="' + dot + '" height="' + dot
        + '" fill="rgb(' + [tone, tone, tone].join(',') + ')"/>';
    }).join('')).join('');
    return { width: size, height: size, url: dataSvg(size, size, image) };
  }
  if (mode === 'halftone-dots') {
    const size = 4 + 16 * tuning.halftoneDotsSize;
    const radius = size * .27 * tuning.halftoneDotsRadius;
    const centers = [[0, 0], [size, 0], [0, size], [size, size], [size / 2, size / 2]];
    const image = '<defs><radialGradient id="dot"><stop stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient></defs>'
      + '<rect width="100%" height="100%" fill="black"/>'
      + centers.map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="' + radius + '" fill="url(#dot)"/>').join('');
    return { width: size, height: size, url: dataSvg(size, size, image) };
  }
  if (mode === 'fluted-glass') {
    const size = 5 + 28 * tuning.flutedGlassSize;
    const image = '<defs><linearGradient id="r"><stop stop-color="rgb(16,128,0)"/><stop offset=".50" stop-color="rgb(240,128,0)"/>'
      + '<stop offset=".51" stop-color="rgb(16,128,0)"/><stop offset="1" stop-color="rgb(240,128,0)"/></linearGradient></defs>'
      + '<rect width="100%" height="100%" fill="url(#r)"/>';
    return { width: size, height: 16, url: dataSvg(size, 16, image) };
  }
  return null;
}

export function transferSteps(steps: number, invert: boolean) {
  const levels = Math.max(2, Math.round(steps));
  return Array.from({ length: levels }, (_, i) => ((invert ? levels - i - 1 : i) / (levels - 1)).toFixed(3)).join(' ');
}

export function nominalLensMap(spread: number) {
  const size = 36;
  const frame = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => {
    const dx = (x + .5 - size / 2) / (size / 2);
    const dy = (y + .5 - size / 2) / (size / 2);
    const power = Math.pow(Math.min(1, Math.hypot(dx, dy)), 1 + 3 * (1 - spread));
    const r = Math.round(clamp(.5 + dx * power * .5) * 255);
    const g = Math.round(clamp(.5 + dy * power * .5) * 255);
    return '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="rgb(' + r + ',' + g + ',0)"/>';
  }).join('')).join('');
  return dataSvg(size, size, frame);
}


export function webPaperGrain(fiber: number, roughness: number) {
  const size = 64;
  const frequency = (0.1 + fiber * .45) + ' ' + (.08 + roughness * .65);
  return dataSvg(size, size, '<defs><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="' + frequency
    + '" numOctaves="' + (1 + Math.round(roughness * 3)) + '" seed="6" stitchTiles="stitch"/>'
    + '<feColorMatrix type="saturate" values="0"/></filter></defs><rect width="100%" height="100%" filter="url(#g)"/>');
}
