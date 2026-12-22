import { getBravaisScale, BRAVAIS_METRICS } from './upstream/library/suites/bravais/bravaisConstants.ts';

// Keep the accepted Mono scale on wide windows; short windows can still shrink to clear the transport.
export function getMonoWallScale(width, height = Infinity) {
  const base = Math.min(getBravaisScale(width), .64);
  const pitch = BRAVAIS_METRICS.cellSize + BRAVAIS_METRICS.gap;
  return Math.min(base, Math.max(.4, (height - 112) / (6 * pitch)));
}
