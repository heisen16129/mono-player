import type { RemoteClient } from '../../../../../packages/plugin-contracts/src/remote-client';

export async function readHostThemeOnce(remote: RemoteClient, root: HTMLElement) {
  const theme = await remote.$mount({ namespace: 'mono.ui-theme-host-service', methods: ['readAppearance'] });
  try {
    const appearance = await theme.readAppearance<{ properties: Record<string, string>; colorScheme: string }>({});
    for (const [name, value] of Object.entries(appearance.properties)) root.style.setProperty(name, value);
    root.style.colorScheme = appearance.colorScheme;
  } finally {
    await theme.$close();
  }
}
