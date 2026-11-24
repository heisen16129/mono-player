import { Service, type Context } from '@deepseek-ai/cordis';
import { EntryGroup, EntryTree } from '@deepseek-ai/cordis-plugin-loader';
import type { AuthorizedLoader } from './authorized-loader';

/** Include tree whose rows and persistence are supplied by the authorized host. */
export class HostInclude extends EntryTree {
  static inject = ['loader'];
  static readonly [EntryGroup.key] = true;

  constructor(context: Context) { super(context); }

  override import(name: string) {
    return (this.ctx.get('loader') as AuthorizedLoader).import(name);
  }

  write() {
    // Activation snapshots are host-owned. File-backed profile persistence is
    // attached by the boot layer, never performed by a renderer filesystem API.
  }

  async* [Service.init]() {
    yield () => this.root.stop();
  }
}
