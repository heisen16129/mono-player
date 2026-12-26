/** L0 recovery must work without Vue, Cordis, or any business plugin. */
export async function loadApplication(root: HTMLElement, load: () => Promise<unknown>): Promise<void> {
  try {
    await load();
  } catch {
    const panel = document.createElement('section');
    panel.setAttribute('role', 'alert');
    panel.style.cssText = 'box-sizing:border-box;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:16px;padding:32px;text-align:center;font-family:system-ui,sans-serif;color:#1f2937;background:#f6f8fc;';
    const title = document.createElement('h1');
    title.textContent = 'Mono 未能启动';
    title.style.cssText = 'margin:0;font-size:24px;font-weight:600;';
    const description = document.createElement('p');
    description.textContent = '请重新加载应用后再试。';
    description.style.cssText = 'margin:0;color:#64748b;';
    const retry = document.createElement('button');
    retry.textContent = '重新加载';
    retry.style.cssText = 'padding:9px 18px;border:1px solid #dbe5f2;border-radius:8px;background:#fff;color:inherit;font:inherit;cursor:pointer;';
    retry.addEventListener('click', () => window.location.reload());
    panel.append(title, description, retry);
    root.replaceChildren(panel);
  }
}
