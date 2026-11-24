import { Context, Service } from '@deepseek-ai/cordis';
import { translations, type LanguagePack } from './translations';

/** A real injectable service; registrations belong to the calling plugin. */
export class I18nService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'mono.i18n');
  }

  scope = translations.scope;

  register(pack: LanguagePack) {
    const release = translations.register(pack);
    this.ctx.effect(() => release);
    return release;
  }
}
