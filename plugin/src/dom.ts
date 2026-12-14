// Small DOM helpers shared by the phone page parts.
import type { IconName } from './iconPaths.ts';
import { iconSvg } from './pixel.ts';

export function byId<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

export function dpr(): number {
  return typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
}

/** Put pixel icon `name` into a box element of box x box CSS px. */
export function setIcon(el: HTMLElement, name: IconName | null, box: number): void {
  el.style.width = `${box}px`;
  el.style.height = `${box}px`;
  el.dataset.icon = name ?? '';
  el.innerHTML = name ? iconSvg(name, box, dpr()) : '';
}

/** Fill every `[data-icon][data-box]` placeholder under root. */
export function fillIcons(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-box]').forEach((el) => {
    const name = el.dataset.icon as IconName | undefined;
    setIcon(el, name || null, Number(el.dataset.box));
  });
}

/** Pressed look for ms (the :active look alone vanishes on a quick tap). */
export function flash(el: HTMLElement, ms: number): void {
  el.classList.add('pressed');
  setTimeout(() => el.classList.remove('pressed'), ms);
}

/** Clipboard write; falls back to a hidden textarea + execCommand. */
export async function copyText(doc: Document, text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = doc.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    doc.body.append(box);
    box.select();
    let ok = false;
    try {
      ok = doc.execCommand('copy');
    } catch {
      ok = false;
    }
    box.remove();
    return ok;
  }
}

/** hh:mm:ss of a date (event times, "checked" caption). */
export function clock(d: Date): string {
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}
