

export function stableStringHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  }

  return hash || 1;
}

export function positiveStableStringHash(value: string) {
  return Math.abs(stableStringHash(value)) || 1;
}
