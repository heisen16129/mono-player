type VersionParts = { core: string[]; pre: string[] };
const number = /^(0|[1-9]\d*)$/;
const identifier = /^[\da-z-]+$/i;

function parseVersion(version: string): VersionParts | undefined {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-z.-]+))?(?:\+([\da-z.-]+))?$/i.exec(version);
  if (!match) return;
  const [ , major, minor, patch, prerelease, build ] = match;
  const pre = prerelease?.split('.') ?? [];
  if (pre.some(part => !identifier.test(part) || (/^\d+$/.test(part) && !number.test(part)))
      || build?.split('.').some(part => !identifier.test(part))) return;
  return { core: [major, minor, patch], pre };
}

function compareNumber(a: string, b: string): number {
  return a.length - b.length || (a === b ? 0 : a < b ? -1 : 1);
}

function compare(a: VersionParts, b: VersionParts): number {
  for (let i = 0; i < a.core.length; i++) {
    const result = compareNumber(a.core[i], b.core[i]);
    if (result) return result;
  }
  if (!a.pre.length || !b.pre.length) return Number(!a.pre.length) - Number(!b.pre.length);
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const left = a.pre[i], right = b.pre[i];
    if (left === right) continue;
    const l = number.test(left), r = number.test(right);
    return l && r ? compareNumber(left, right) : l !== r ? (l ? -1 : 1) : left < right ? -1 : 1;
  }
  return a.pre.length - b.pre.length;
}

export function marketAction(available: string, installed?: string): 'download' | 'installed' | 'download-update' {
  if (installed === undefined) return 'download';
  const next = parseVersion(available), current = parseVersion(installed);
  return next && current && compare(next, current) > 0 ? 'download-update' : 'installed';
}
