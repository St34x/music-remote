// Phone-side diagnostics panel: Run checks + Copy buttons and a read-only text box. DOM only.

export type DiagPanel = { setText(text: string): void; setBusy(busy: boolean): void };

function byId<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

async function copyText(doc: Document, box: HTMLTextAreaElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(box.value);
    return true;
  } catch {
    box.focus();
    box.select();
    return doc.execCommand('copy');
  }
}

export function mountDiagPanel(doc: Document, onRun: () => void): DiagPanel {
  const box = byId<HTMLTextAreaElement>(doc, 'diag');
  const run = byId<HTMLButtonElement>(doc, 'diag-run');
  const copy = byId<HTMLButtonElement>(doc, 'diag-copy');
  run.addEventListener('click', () => onRun());
  copy.addEventListener('click', () => {
    void copyText(doc, box).then((ok) => {
      copy.textContent = ok ? 'Copied' : 'Select the text and copy';
    });
  });
  return {
    setText(text) {
      box.value = text;
      copy.textContent = 'Copy';
    },
    setBusy(busy) {
      run.disabled = busy;
      run.textContent = busy ? 'Running checks' : 'Run checks';
    },
  };
}
