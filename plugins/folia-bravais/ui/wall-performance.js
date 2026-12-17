// The camera can move within the already mounted world without reconciling its tiles.
export const expandWallBounds = (bounds, padding) => ({
  left: bounds.left - padding, right: bounds.right + padding,
  top: bounds.top - padding, bottom: bounds.bottom + padding,
});
export function needsWallCull(visible, mounted, margin) {
  return !mounted || visible.left < mounted.left + margin || visible.right > mounted.right - margin ||
    visible.top < mounted.top + margin || visible.bottom > mounted.bottom - margin;
}
