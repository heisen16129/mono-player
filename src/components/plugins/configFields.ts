import type { PluginConfigSchema } from '../../../packages/plugin-contracts/src/config';

export function pluginManagerFields(schema: PluginConfigSchema | undefined): PluginConfigSchema['fields'] {
  return Object.fromEntries(Object.entries(schema?.fields ?? {}).filter(([, field]) => field.showInPluginManager !== false));
}
