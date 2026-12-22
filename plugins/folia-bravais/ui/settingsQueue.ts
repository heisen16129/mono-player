import type { ConfigSnapshot, ConfigValue, ConfigValues } from '../../../packages/plugin-contracts/src/config';

interface ConfigAccess {
  read(): Promise<ConfigSnapshot>;
  write(snapshot: ConfigSnapshot, value: ConfigValues): Promise<ConfigSnapshot>;
}

/** Serialize field changes without locking the entire settings panel. */
export function createPackageSettingsQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return (access: ConfigAccess, key: string, value: ConfigValue): Promise<ConfigSnapshot> => {
    const result = tail.then(async () => {
      const attempt = async () => {
        const current = await access.read();
        if (current.valid && current.value[key] === value) return current;
        return access.write(current, { ...current.value, [key]: value });
      };
      try { return await attempt(); }
      catch (error) {
        if ((error as {code?:string} | null)?.code !== 'CONFLICT') throw error;
        return attempt();
      }
    });
    tail = result.catch(() => {});
    return result;
  };
}
