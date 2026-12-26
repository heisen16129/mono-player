import { defineComponent, h, ref, type PropType } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type { ClientHomepageActions } from '../../../src/mono-web/contracts/src/client-homepage';
import type { RemoteMethodContract } from '../../../src/mono-web/contracts/src/remote-export';
import type {} from '../../../src/mono-web/src/plugins/ui-slots';
import pkg from '../package.json';

const serviceId = 'org.mono.folia-bravais.ui-actions';

export const shortcuts = {
  [serviceId]: {
    toggleHomepage: {
      shortcut: {
        id: 'toggle-homepage',
        labelKey: 'shortcuts.toggleHomepage',
        label: '切换 Folia Bravais 主页',
        iconUrl: 'data:image/webp;base64,' + pkg.mono.plugin.iconWebp,
      },
    },
  },
} satisfies Record<string, Record<string, Partial<RemoteMethodContract>>>;

export function registerHomepageAction(ctx: Context, homepage: ClientHomepageActions) {
  async function toggleHomepage() {
    await homepage.toggle('folia-home-layout');
    return null;
  }
  ctx.provide(serviceId, { toggleHomepage });

  const MenuAction = defineComponent({
    props: {
      disabled: Boolean,
      isActiveHomepage: Boolean,
      runAction: Function as PropType<(invoke: () => Promise<void>) => Promise<void>>,
    },
    setup(props) {
      const pending = ref(false);
      async function click() {
        if (props.disabled || pending.value) return;
        pending.value = true;
        try {
          const invoke = async () => { await toggleHomepage(); };
          if (props.runAction) await props.runAction(invoke);
          else await invoke();
        } catch (error) {
          console.warn('Folia homepage action failed', error);
        } finally {
          pending.value = false;
        }
      }
      return () => props.isActiveHomepage ? null : h('button', {
        type: 'button', disabled: props.disabled || pending.value, onClick: click,
      }, '使用此插件作为主页');
    },
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('plugins.card-actions', slot => slot.register({
    kind: 'keyed', key: 'org.mono.folia-bravais', component: MenuAction,
  })));
}
