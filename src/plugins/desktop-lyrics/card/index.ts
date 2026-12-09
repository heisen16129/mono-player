import { withPluginContext } from '../../remote-client/vue';
import { bindRuntimeEvents } from '../../plugin-manager-ui/runtimeEvents';
import { defineComponent, h } from 'vue';
import { createCardSessions } from './sessions';
import { createPluginPageHost } from '../../../plugin-host/pages/host';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import * as manifest from '../../../../plugin/playback-card/plugin.json';
import DesktopCard from './DesktopCard.vue';
import type { DesktopStyles } from '../styles';
import { createCardCatalog } from './catalog';
import { externalPageCatalogHost } from '../../content/external-pages/platform';
import ExternalCard from './ExternalCard.vue';
import { withArtwork } from '../../../composables/useArtworkResource';

export function createCardLyricsPlugin(styles: DesktopStyles): Plugin<void> {
  return { name: 'mono.desktop-lyrics.card', inject: ['mono.remote-client'], apply(ctx: Context) {
    bindRuntimeEvents(ctx);
    const options = manifest.configSchema.fields.find(field => field.key === 'cardStyle')?.options ?? [];
    ctx.effect(() => styles.register(options.map(option => ({ ...option, width: 380, height: 540, component: DesktopCard }))));
    ctx.effect(() => {
      const sessions = createCardSessions(createPluginPageHost(ctx));
      const surface = withArtwork(withPluginContext(ExternalCard, ctx), ctx);
      const component = defineComponent({ inheritAttrs: false, setup(_, { attrs }) {
        return () => h(surface, { ...attrs, createSession: sessions.open });
      } });
      const catalog = createCardCatalog(styles, externalPageCatalogHost(ctx), component);
      return () => { catalog.dispose(); return sessions.close(); };
    });
  } };
}
