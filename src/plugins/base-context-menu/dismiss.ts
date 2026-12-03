export function listenForMenuDismiss(close: () => void) {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('click', close);
  document.addEventListener('contextmenu', close);
  return () => {
    document.removeEventListener('click', close);
    document.removeEventListener('contextmenu', close);
  };
}
