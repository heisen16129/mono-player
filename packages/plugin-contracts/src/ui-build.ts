/** Build metadata is descriptive; it never grants main-context execution trust. */
export interface TrustedUIBuild {
  format: 'mono-ui-factory-v1';
  entry: 'ui.mjs';
  styles: readonly string[];
  sharedDependencies: Readonly<Record<'vue' | '@deepseek-ai/cordis', string>>;
  files: Readonly<Record<string, string>>;
}
