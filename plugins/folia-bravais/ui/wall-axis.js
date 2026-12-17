// Folia Bravais: the seam axis is independent of the wall's world coordinates.
import { BRAVAIS_METRICS, BRAVAIS_SEAM_ROW_HOME_HEIGHT, BRAVAIS_SEAM_ROW_FULL_HEIGHT, BRAVAIS_SEAM_ROW_SPINE_HEIGHT }
  from './upstream/library/suites/bravais/bravaisConstants.ts';
import { blockSeamPlan, blockSeamPlanY, SEAM_EDGE_MARGIN } from './upstream/components/wall/seamPlan.ts';

export function resolveSeamAxis(direction, view, forceVertical = false) {
  if (forceVertical) return 'x';
  const portrait = view.width * 11 <= view.height * 10;
  return direction === 'horizontal' || (direction === 'auto-reverse' ? !portrait : direction === 'auto' && portrait) ? 'y' : 'x';
}
export const seamRowHeight = variant => variant === 'search' || variant === 'full' ? BRAVAIS_SEAM_ROW_FULL_HEIGHT :
  variant === 'spine' ? BRAVAIS_SEAM_ROW_SPINE_HEIGHT : BRAVAIS_SEAM_ROW_HOME_HEIGHT;

// Keep a visible block boundary; move the camera only enough to fit the new opening.
export function placeSeamAxis(axis, center, view, size, prefer) {
  const extent = axis === 'y' ? view.height : view.width;
  const line = axis === 'y' ? view.height / 2 : view.lineX ?? view.width / 2;
  const position = line + (prefer - center[axis]) * view.scale;
  const existing = prefer != null && position > 0 && position < extent ? prefer : undefined;
  const options = {openWidth:size,view,metrics:BRAVAIS_METRICS,edge:Math.min(SEAM_EDGE_MARGIN,Math.max(0,(extent-size)/2))};
  if (axis === 'y') {
    const {y,cameraY} = blockSeamPlanY({...options,cameraY:center.y,preferY:existing});
    return {anchor:y,center:cameraY};
  }
  const {x,cameraX} = blockSeamPlan({...options,cameraX:center.x,preferX:existing});
  return {anchor:x,center:cameraX};
}

export function paintWallSeamOrientation(scene, seam, plan) {
  const row = plan.geometry.seam.axis === 'y';
  scene.dataset.bravaisSeamAxis = seam.dataset.bravaisSeamAxis = row ? 'y' : 'x';
  seam.style.width = row ? '100%' : plan.geometry.seam.width+'px';
  seam.style.height = row ? plan.geometry.seam.width+'px' : '';
  seam.toggleAttribute('data-folia-row-settled',row && !plan.opening && Math.abs(plan.geometry.seam.width-plan.targetWidth)<.5);
  if (row) {
    seam.style.setProperty('--folia-row-layout-height',plan.targetWidth+'px');
    seam.dataset.bravaisSeamHalf = plan.geometry.seam.y < plan.view.height / 2 ? 'top' : 'bottom';
  } else {
    seam.style.removeProperty('--folia-row-layout-height');
    delete seam.dataset.bravaisSeamHalf;
  }
  const routes = seam.querySelector('#routes');
  if (routes) routes.setAttribute('aria-orientation',row ? 'horizontal' : 'vertical');
}

export const wallSide = (slot,anchorX,anchorY) => (anchorY != null ? slot.centerY < anchorY : slot.centerX < anchorX) ? 'left' : 'right';
