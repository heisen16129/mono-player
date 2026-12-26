import { loadApplication } from './application';
import { isDesktopCarrier } from '../platform/environment';
import { preventBrowserMenu } from '../platform/window/contextMenu';

if (isDesktopCarrier()) document.addEventListener('contextmenu', preventBrowserMenu, true);

void loadApplication(document.getElementById('app')!, async () => {
  const { initializeHostClient } = await import('../platform/host');
  await initializeHostClient();
  await import('../main');
});
