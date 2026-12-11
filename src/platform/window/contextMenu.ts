const textInputs = new Set(['text', 'search', 'password', 'email', 'url', 'tel', 'number']);

export function preventBrowserMenu(event: MouseEvent) {
  const target = event.composedPath()[0];
  if (target instanceof HTMLElement && target.isContentEditable) return;
  if (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && textInputs.has(target.type))) return;
  event.preventDefault();
}
