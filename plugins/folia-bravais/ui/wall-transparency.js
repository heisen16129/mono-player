// Folia's block plates and split-flap schedule, adapted to retained DOM tiles.
import { getPlateFrame, buildPlatePath, isAboveAnchor, isLeftOfAnchor } from './upstream/library/suites/bravais/bravaisPlateGeometry.ts';
import { planFlip, FLIP_DURATION_MS } from './upstream/components/wall/flipPlan.ts';
import { BRAVAIS_METRICS, BRAVAIS_REDUCED_FADE_MS } from './upstream/library/suites/bravais/bravaisConstants.ts';

const svgNS = 'http://www.w3.org/2000/svg';
const place = (node, box) => {
  Object.assign(node.style,{width:box.width+'px',height:box.height+'px',transform:'translate('+box.x+'px,'+box.y+'px)'});
};
export function createWallTransparency(worlds) {
  const plates = new Map(), windows = new Map(), motion = new Set();
  const signatures = block => block.apertures.map(({slot:s}) => ['x','y','width','height'].map(k=>s[k]).join(':')).join(';');
  function update(blocks, anchorX, anchorY = null) {
    const active = new Set(), activeWindows = new Set();
    for (const block of blocks) {
      const {key,column,row,apertures} = block;
      active.add(key);
      let plate = plates.get(key);
      if (!plate) {
        const node = document.createElementNS(svgNS,'svg'), path = document.createElementNS(svgNS,'path');
        node.setAttribute('class','bravais-block-plate folia-wall-plate');
        node.setAttribute('aria-hidden','true'); node.setAttribute('focusable','false');
        path.setAttribute('fill-rule','evenodd'); node.append(path);
        plate = {node,path,stamp:null}; plates.set(key,plate);
      }
      const frame = getPlateFrame(column,row,anchorX,undefined,anchorY), stamp = [frame.x,frame.y,frame.width,frame.height,signatures(block)].join(':');
      const side = (anchorY != null ? isAboveAnchor(row,anchorY) : isLeftOfAnchor(column,anchorX)) ? 'left' : 'right';
      if (plate.node.parentNode !== worlds[side]) worlds[side].prepend(plate.node);
      if (plate.stamp !== stamp) {
        plate.stamp = stamp;
        place(plate.node,frame); plate.node.setAttribute('viewBox','0 0 '+frame.width+' '+frame.height);
        plate.path.setAttribute('d',buildPlatePath(frame,apertures.map(({slot})=>slot)));
        plate.node.dataset.bravaisPlateBlock = key;
        plate.node.dataset.bravaisPlateHoles = String(apertures.length);
      }
      for (const {slot,kind} of apertures) if (kind==='window') {
        activeWindows.add(slot.key);
        let entry = windows.get(slot.key);
        if (!entry) {
          const node = document.createElement('span');
          node.className = 'folia-wall-window';
          node.setAttribute('aria-hidden','true');
          entry = {node}; windows.set(slot.key,entry);
        }
        entry.slot = slot;
        if (entry.node.parentNode !== worlds[side]) worlds[side].append(entry.node);
        const pose=[slot.x,slot.y,slot.width,slot.height].join(':');
        if (entry.pose!==pose) { entry.pose=pose; place(entry.node,slot); }
      }
    }
    for (const [key,item] of plates) if (!active.has(key)) { item.node.remove(); plates.delete(key); }
    for (const [key,item] of windows) if (!activeWindows.has(key)) { item.node.remove(); windows.delete(key); }
  }
  function faces(nodes) {
    const all = new Map([...windows].map(([key,{slot,node}])=>[key,{slot,node,identity:'window'}]));
    for (const view of nodes.values()) {
      if (view.cell) all.set(view.slot,{slot:view.cell,node:view.tile,identity:view.identity});
    }
    return all;
  }
  function cancel() { for (const dispose of motion) dispose(); motion.clear(); }
  function flip(before,after,plan) {
    const changes = [...new Set([...before.keys(),...after.keys()])].map(key=>{
      const first = before.get(key), second = after.get(key);
      return {slot:second?.slot ?? first.slot,from:first?.identity ?? null,to:second?.identity ?? null};
    });
    const {flips} = planFlip({changes,origin:plan.anchorY != null ? {kind:'seam-edges',y:plan.anchorY} : {kind:'seam-edges',x:plan.anchorX},visible:plan.visible,metrics:BRAVAIS_METRICS});
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const half = (reduced ? BRAVAIS_REDUCED_FADE_MS : FLIP_DURATION_MS)/2;
    for (const {key,delay,direction} of flips) {
      const old = before.get(key), live = after.get(key), base = old?.base;
      if (!old?.clone && !live?.node) continue;
      const elapsed = reduced ? 0 : delay;
      const animations = [], ghost = old?.clone;
      let dispose;
      const spin = angle => 'perspective(1000px) rotate'+(plan.anchorY!=null?'X':'Y')+'('+angle+'deg)';
      const attach = (node,frames,timing) => animations.push(node.animate(frames,timing));
      if (ghost && base?.isConnected) {
        ghost.classList.add('folia-wall-flip-ghost'); ghost.inert = true;
        ghost.setAttribute('aria-hidden','true');
        ghost.removeAttribute('id'); for (const child of ghost.querySelectorAll('[id]')) child.removeAttribute('id');
        ghost.dataset.foliaLookFlip='out'; base.append(ghost);
        attach(ghost,reduced ? [{opacity:1},{opacity:0}] :
          [{transform:spin(0),opacity:1},{transform:spin(90*direction),opacity:1}], {
          duration:half,delay:elapsed,easing:'ease-in',fill:'both',composite:'add',
        });
        animations.at(-1).finished.then(()=>ghost.remove(),()=>{});
      }
      if (live?.node) {
        live.node.dataset.foliaLookFlip='in';
        if (reduced) attach(live.node,[{opacity:0},{opacity:1}],{
          duration:half,delay:elapsed+half,easing:'ease-out',fill:'backwards',
        });
        else {
          attach(live.node,[{transform:spin(-90*direction)},{transform:spin(0)}],{
            duration:half,delay:elapsed+half,easing:'ease-out',fill:'backwards',composite:'add',
          });
          attach(live.node,[{opacity:0},{opacity:1}],{
            duration:1,delay:elapsed+half,fill:'backwards',easing:'steps(1,end)',
          });
        }
      }
      dispose = () => {
        for (const animation of animations) animation.cancel();
        ghost?.remove();
        if (live?.node) delete live.node.dataset.foliaLookFlip;
        motion.delete(dispose);
      };
      motion.add(dispose);
      void Promise.allSettled(animations.map(a=>a.finished)).then(()=>{ if (motion.has(dispose)) dispose(); });
    }
  }
  return { update, faces, cancel,
    capture(nodes) {
      cancel();
      const all=faces(nodes);
      for (const face of all.values()) {
        if (face.node?.isConnected) { face.clone=face.node.cloneNode(true); face.base=face.node.parentNode; }
      }
      return all;
    },
    flip,
    dispose(){ cancel(); update([],0); },
  };
}
