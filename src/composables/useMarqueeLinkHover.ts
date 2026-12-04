import { onScopeDispose } from 'vue';

export function useMarqueeLinkHover(container: () => HTMLElement | null, overflowing: () => boolean, selector: string) {
  let pointer: { x: number; y: number } | undefined;
  let hovered: HTMLElement | null = null, hoveredContainer: HTMLElement | null = null;
  let frame: number | undefined;

  function setHovered(root: HTMLElement | null, link: HTMLElement | null) {
    if (hovered !== link) {
      hovered?.classList.remove('is-hovered');
      link?.classList.add('is-hovered');
      hovered = link;
    }
    if (hoveredContainer !== root) hoveredContainer?.classList.remove('has-hovered-link');
    root?.classList.toggle('has-hovered-link', Boolean(link));
    hoveredContainer = root;
  }
  function clear() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    pointer = undefined;
    setHovered(null, null);
  }
  function updateHover() {
    frame = undefined;
    const root = container();
    if (!root || !pointer) { clear(); return; }
    const target = root.ownerDocument.elementFromPoint(pointer.x, pointer.y);
    const inside = target !== null && root.contains(target);
    const link = inside ? target.closest<HTMLElement>(selector) : null;
    setHovered(root, link);
    if (inside && overflowing()) frame = requestAnimationFrame(updateHover);
  }
  function refresh() {
    if (!pointer) return;
    if (frame !== undefined) cancelAnimationFrame(frame);
    updateHover();
  }
  function updatePointer(event: PointerEvent) {
    pointer = { x: event.clientX, y: event.clientY };
    refresh();
  }
  onScopeDispose(clear);
  return { updatePointer, refresh, clear };
}
