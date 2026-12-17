/** Lattice PosterWall.tsx viewport breakpoints and wall-cell geometry (Folia, AGPL-3.0). */
const SOURCE_CELL = 128, SOURCE_GAP = 8;
// Adjacent regular covers keep Mono's existing gapless pitch; only the open face uses the source inset.
export const LATTICE_METRICS = Object.freeze({ cellSize: SOURCE_CELL + SOURCE_GAP, gap: 0 });
export const getLatticeExpandedFace = r => ({
  x:r.x + SOURCE_GAP/2, y:r.y + SOURCE_GAP/2,
  width:r.width - SOURCE_GAP, height:r.height - SOURCE_GAP,
});
export const getLatticeWallScale = width => width < 640 ? .52 : width < 1100 ? .64 : .76;
