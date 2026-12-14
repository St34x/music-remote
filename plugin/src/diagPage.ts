// Diagnostics sub-page: Run checks / Copy report, the report card with a summary row, and the event
// list (newest last). DOM only; the report text comes from diagnostics.ts (token never printed).
import { byId, clock, copyText, flash, setIcon } from './dom.ts';

export type DiagSummary = { failed: number; total: number };

export type DiagDeps = {
  logSize: number;
  copiedMs: number;
  pressFlashMs: number;
  announce: (text: string) => void;
  onRun: () => void;
};

export function summaryText(s: DiagSummary): string {
  return s.failed === 0 ? `All ${s.total} checks passed` : `${s.failed} of ${s.total} checks failed`;
}

export function mountDiagPage(doc: Document, deps: DiagDeps) {
  const $ = <T extends HTMLElement>(id: string) => byId<T>(doc, id);
  const run = $<HTMLButtonElement>('diag-run');
  const copy = $<HTMLButtonElement>('diag-copy');
  const lines = $('diag');
  const log = $<HTMLOListElement>('log');
  let text = '';
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  function copyLabel(copied: boolean): void {
    setIcon($('diag-copy-icon'), copied ? 'check' : 'copy', 24);
    $('diag-copy-text').textContent = copied ? 'Copied' : 'Copy report';
  }

  run.addEventListener('click', () => {
    flash(run, deps.pressFlashMs);
    deps.onRun();
  });
  copy.addEventListener('click', () => {
    flash(copy, deps.pressFlashMs);
    void copyText(doc, text).then((ok) => {
      if (!ok) {
        // No clipboard here: select the report so it can be copied by hand.
        const range = doc.createRange();
        range.selectNodeContents(lines);
        doc.getSelection()?.removeAllRanges();
        doc.getSelection()?.addRange(range);
        $('diag-copy-text').textContent = 'Select the text and copy';
        return;
      }
      copyLabel(true);
      deps.announce('Report copied');
      if (copiedTimer !== null) clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => copyLabel(false), deps.copiedMs);
    });
  });

  return {
    setReport(report: string, summary: DiagSummary | null, checkedAt: Date | null): void {
      text = report;
      lines.textContent = report;
      $('checked').textContent = checkedAt ? `checked ${clock(checkedAt)}` : '';
      const row = $('summary');
      row.hidden = summary === null;
      if (!summary) return;
      const icon = $('summary-icon');
      setIcon(icon, summary.failed === 0 ? 'check' : 'warning', 24);
      icon.dataset.tone = summary.failed === 0 ? 'ok' : 'crit';
      $('summary-text').textContent = summaryText(summary);
    },
    setBusy(busy: boolean): void {
      run.disabled = busy;
      $('diag-run-text').textContent = busy ? 'Running checks' : 'Run checks';
    },
    logEvent(message: string, at: Date): void {
      const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
      const li = doc.createElement('li');
      const time = doc.createElement('span');
      time.className = 'time';
      time.textContent = clock(at);
      const body = doc.createElement('span');
      body.className = 'text';
      body.textContent = message;
      li.append(time, body);
      log.append(li);
      while (log.children.length > deps.logSize) log.firstElementChild?.remove();
      if (atEnd) log.scrollTop = log.scrollHeight;
    },
  };
}

export type DiagPage = ReturnType<typeof mountDiagPage>;
