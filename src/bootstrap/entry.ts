import { loadApplication } from './application';

void loadApplication(document.getElementById('app')!, async () => {
  const { initializeHostClient } = await import('../platform/host');
  await initializeHostClient();
  await import('../main');
});
