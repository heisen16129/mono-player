import { hostClient } from '../platform/host/index';
import { startupState } from '../plugin-host/startup/state';

export function traceStartup(stage: string) {
  const elapsedMs = performance.now();
  startupState.record(stage, elapsedMs);
  console.info(`[startup] ${stage} frontend_ms=${Math.round(elapsedMs)}`);
  if (hostClient.capabilities.startupDiagnostics) {
    void hostClient.traceStartup(stage, elapsedMs).catch(() => {});
  }
}
