import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.length !== 2) {
  console.error('Usage: npm run plugins:rebuild:pack -- <source-directory> <output.mono-plugin>');
  process.exit(2);
}
const root = fileURLToPath(new URL('../',import.meta.url));
// Deliberately use an independent Cargo project and target tree. Packing JS
// plugins must not rebuild or invalidate the desktop application's Rust artifacts.
const tool = path.join(root, 'tools', 'plugin-pack');
const result = spawnSync('cargo', ['run', '--offline', '--locked',
  '--manifest-path', path.join(tool, 'Cargo.toml'), '--target-dir', path.join(tool, 'target'),
  '--bin', 'mono-plugin-pack', '--', ...args.map(value => path.resolve(value))], { stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
