/** Network carrier metadata; business payloads retain their existing contracts. */
export interface WebRuntimeInfo {
  apiVersion: 2;
  webVersion: 1;
  csrf: string;
  capabilities: { nativeWindows: boolean; systemFonts: boolean; startupDiagnostics: boolean };
}
export interface WebPageLease { page: string }
export const WEB_HOST_BASE = '/api/mono';
