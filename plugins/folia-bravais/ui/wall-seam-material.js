import { libraryWallSeamStyleVars } from '../../../packages/plugin-contracts/src/paperSwatches.ts';

const tokens = ['--bravais-seam-paper','--bravais-seam-surface','--bravais-seam-print-ink','--bravais-seam-print-ink-soft'];
export function paintSeamMaterial(scene, { seamClear, seamStyle, backdropBlur }) {
  scene.classList.toggle('has-clear-seam', seamClear);
  scene.classList.toggle('has-backdrop-blur', backdropBlur);
  scene.dataset.bravaisSeamStyle = seamClear ? 'clear' : seamStyle;
  const vars = seamClear ? null : libraryWallSeamStyleVars(seamStyle);
  for (const key of tokens) {
    if (vars?.[key]) scene.style.setProperty(key,vars[key]);
    else scene.style.removeProperty(key);
  }
}
export function paintSeamCutout(scene, plan) {
  const { seam, tilt } = plan.geometry;
  const open=scene.dataset.light==='solid' && scene.classList.contains('has-clear-seam')
    && !scene.matches('.album-mode,.artist-mode') && seam.width>27;
  scene.toggleAttribute('data-folia-cutout', open);
  if (!open) return;
  const horizontal=seam.axis==='y';
  const angle=horizontal ? 180 : 90+tilt.deg;
  const rad=tilt.deg*Math.PI/180;
  const offset=horizontal ? seam.y-plan.view.height/2
    : Math.cos(rad)*(seam.x-plan.view.width/2) + Math.sin(rad)*(tilt.pivotY-plan.view.height/2);
  const start=(offset-seam.width/2).toFixed(2), end=(offset+seam.width/2).toFixed(2);
  scene.style.setProperty('--folia-cutout-mask', 'linear-gradient('+angle+'deg,#000 calc(50% + '+start+'px),transparent calc(50% + '+start+'px) calc(50% + '+end+'px),#000 calc(50% + '+end+'px))');
}
