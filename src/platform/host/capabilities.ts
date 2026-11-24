/** Capabilities implemented by the desktop carrier, independent of business services. */
export interface HostCapabilities {
  readonly nativeWindows: boolean;
  readonly systemFonts: boolean;
  readonly startupDiagnostics: boolean;
}

export function desktopCapabilities(connected: boolean, windows: boolean): HostCapabilities {
  return Object.freeze({ nativeWindows: connected, systemFonts: connected && windows, startupDiagnostics: connected });
}
