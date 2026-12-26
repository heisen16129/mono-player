import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
const directory = resolve(process.argv[2] || 'src/mono-desktop/target/release/bundle/nsis');
const config = JSON.parse(await readFile('src/mono-desktop/tauri.conf.json', 'utf8'));
const name = (await readdir(directory)).find(name => name.endsWith('_' + config.version + '_x64-setup.exe'));
if (!name) throw new Error('Matching Windows installer not found');
const signature = (await readFile(resolve(directory, name + '.sig'), 'utf8')).trim();
if (!signature) throw new Error('Missing updater signature');
const manifest = {
  version: config.version,
  notes: '新增程序更新插件：检查版本、下载更新、确认安装并重启。包含当前工作区的播放器、存储、CLI 和界面改动。',
  pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': { signature, url: 'https://github.com/heisen16129/mono-player/releases/download/v' + config.version + '/' + encodeURIComponent(basename(name).replaceAll(' ', '.')) } },
};
await writeFile(resolve(directory, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(resolve(directory, 'latest.json'));

