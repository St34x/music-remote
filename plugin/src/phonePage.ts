// Phone-side page: token form, connection status, event log. DOM only, no SDK.
import type { Link } from './controller.ts';

export type PhonePage = {
  setToken(token: string): void;
  setStatus(text: string): void;
  logEvent(text: string): void;
};

const LINK_TEXT: Record<Link, string> = {
  connecting: 'Connecting to helper',
  ok: 'Connected to helper',
  'helper-down': 'Helper not running (health check failed)',
  blocked: 'Blocked by app (health works, token calls fail)',
  'helper-error': 'Helper error (unexpected HTTP status)',
  unauthorized: 'Wrong token (rejected by helper)',
  unpaired: 'No token saved',
};

export function linkText(link: Link): string {
  return LINK_TEXT[link];
}

function el<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

export function mountPhonePage(doc: Document, logSize: number, onSave: (token: string) => void): PhonePage {
  const input = el<HTMLInputElement>(doc, 'token');
  const form = el<HTMLFormElement>(doc, 'token-form');
  const status = el<HTMLElement>(doc, 'status');
  const log = el<HTMLOListElement>(doc, 'log');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    onSave(input.value.trim());
  });
  return {
    setToken(token) {
      input.value = token;
    },
    setStatus(text) {
      status.textContent = text;
    },
    logEvent(text) {
      const li = doc.createElement('li');
      li.textContent = `${new Date().toLocaleTimeString()} ${text}`;
      log.prepend(li);
      while (log.children.length > logSize) log.lastElementChild?.remove();
    },
  };
}
