export function shouldSkipWindowDrag(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return true;

  return Boolean(
    target.closest(
      [
        'button',
        'form',
        'a',
        'input',
        'select',
        'textarea',
        '[role="button"]',
        '[role="menu"]',
        'iframe',
        '[data-window-no-drag]',
      ].join(', '),
    ),
  );
}
