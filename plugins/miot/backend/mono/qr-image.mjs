const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const maxImageBytes = 32 * 1024;

export async function loadLoginQrImage(address, fetchImage = fetch) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('登录二维码地址无效');

  const response = await fetchImage(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (!response.ok || !response.body || !imageTypes.has(type)) {
    await response.body?.cancel();
    throw new Error('小米未返回可显示的登录二维码');
  }

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxImageBytes) {
        await reader.cancel();
        throw new Error('登录二维码图片过大');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new Error('登录二维码图片为空');
  return `data:${type};base64,${Buffer.concat(chunks, size).toString('base64')}`;
}
