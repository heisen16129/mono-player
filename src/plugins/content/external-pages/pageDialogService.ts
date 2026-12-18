import { computed, shallowRef } from 'vue';

export const PACKAGE_PAGE_DIALOG_SERVICE = 'mono.package-page-dialog';

export interface PackagePageDialogRequest {
  readonly owner: symbol;
  readonly pluginId: string;
  readonly expectedRevision: string;
  readonly label: string;
}

/** Trusted shell service: slot actions supply their installed package identity. */
export function createPackagePageDialogService() {
  const active = shallowRef<PackagePageDialogRequest>();
  const closing = shallowRef(false);

  function openPageDialog(request: PackagePageDialogRequest) {
    if (active.value || closing.value) return;
    active.value = { ...request };
  }

  async function closePageDialog(owner: symbol, cleanup?: () => Promise<void> | undefined) {
    if (active.value?.owner !== owner || closing.value) return;
    closing.value = true;
    try {
      let pending: Promise<void> | undefined;
      try { pending = cleanup?.(); }
      finally { active.value = undefined; }
      await pending;
    } catch (error) {
      console.warn('Plugin page cleanup failed', error);
    } finally {
      closing.value = false;
    }
  }

  return {
    active: computed(() => active.value),
    closing: computed(() => closing.value),
    openPageDialog,
    closePageDialog,
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.package-page-dialog': ReturnType<typeof createPackagePageDialogService>;
  }
}
