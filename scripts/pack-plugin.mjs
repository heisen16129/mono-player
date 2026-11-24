import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.length !== 2) {
  console.error('Usage: npm run plugins:rebuild:pack -- <source-directory> <output.mono-plugin>');
  process.exit(2);
}
const root = fileURLToPath(new URL('../',import.meta.url));
const result = spawnSync('cargo',['run','--offline','--manifest-path',path.join(root,'src-tauri/Cargo.toml'),
  '--example','plugin_pack','--',...args.map(value => path.resolve(value))],{stdio:'inherit',windowsHide:true});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
