export function normalizePath(path: string) {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLocaleLowerCase();
}

export function folderTitle(path: string) {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || path;
}

export function displayPath(path: string) {
  if (path.startsWith('\\\\?\\UNC\\')) return '\\\\' + path.slice(8);
  return path.startsWith('\\\\?\\') ? path.slice(4) : path;
}
