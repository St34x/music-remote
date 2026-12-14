// Now Playing main page: DOM rendering of a PhoneModel and the control wiring (spec sections 2, 3, 6, 7).
import type { PhoneSettings } from './config.ts';
import { byId, dpr, flash, setIcon } from './dom.ts';
import type { ArtStep, ControlId } from './phoneLogic.ts';
import { CARDS, progressValueText, timeText } from './phoneView.ts';
import type { CardKind, PhoneModel } from './phoneView.ts';
import { digitsSvg, eqSvg, filledCells, meterSvg, placeholderDots, progressCells, progressSvg } from './pixel.ts';

export type NowPlayingDeps = {
  phone: PhoneSettings;
  onControl: (id: ControlId) => void;
  onCheckNow: () => void;
  onOpenSettings: (focusToken: boolean) => void;
  onInstallLink: (el: HTMLElement) => void;
  onArtError: (artId: string | null) => void;
};

const TRANSPORT: readonly ControlId[] = ['prev', 'seekBack', 'toggle', 'seekFwd', 'next'];

/** Content width and art side from the viewport (spec 2, "Responsive"). */
export function pageGeometry(vw: number, vh: number): { cw: number; art: number } {
  const cw = Math.max(160, Math.min(vw - 64, 420));
  const art = Math.max(160, Math.min(cw, vh - 388));
  return { cw, art: Math.min(art, cw) };
}

export function mountNowPlaying(doc: Document, deps: NowPlayingDeps) {
  const $ = <T extends HTMLElement>(id: string) => byId<T>(doc, id);
  const memo = new Map<string, string>();
  /** Set only when changed (render runs every second). */
  const put = (key: string, value: string, apply: () => void): void => {
    if (memo.get(key) === value) return;
    memo.set(key, value);
    apply();
  };
  let geo = { cw: 296, art: 296 };
  let imgs = [$<HTMLImageElement>('art-a'), $<HTMLImageElement>('art-b')];
  let pendingArt: string | null = null;
  let last: PhoneModel | null = null;

  function layout(): void {
    geo = pageGeometry(window.innerWidth, window.innerHeight);
    const root = doc.documentElement.style;
    root.setProperty('--cw', `${geo.cw}px`);
    root.setProperty('--art', `${geo.art}px`);
    root.setProperty('--eq-ms', `${deps.phone.eqFrameMs}ms`);
    $('ph-dots').innerHTML = placeholderDots(geo.art);
    memo.clear();
    if (last) render(last);
  }

  function renderCard(kind: CardKind | null): void {
    const card = $('card');
    put('card', kind ?? '', () => {
      card.hidden = kind === null;
      if (!kind) return;
      const c = CARDS[kind];
      const glyph = $('card-glyph');
      setIcon(glyph, c.glyph, 48);
      glyph.dataset.tone = c.tone;
      $('card-heading').textContent = c.heading;
      $('card-body').textContent = c.body;
      const steps = $('card-steps');
      steps.replaceChildren(
        ...c.steps.map((text, i) => {
          const li = doc.createElement('li');
          const num = doc.createElement('span');
          num.className = 'num';
          num.textContent = String(i + 1);
          li.append(num);
          if (kind === 'pair' && i === 0) {
            const a = doc.createElement('button');
            a.type = 'button';
            a.className = 'link';
            a.textContent = text;
            a.setAttribute('aria-label', 'Download helper app (opens browser)');
            a.addEventListener('click', () => deps.onInstallLink(a));
            li.append(a);
          } else li.append(text);
          return li;
        }),
      );
      $('card-check').hidden = !c.buttons.includes('check');
      $('card-settings').hidden = !c.buttons.includes('settings');
    });
  }

  function renderText(m: PhoneModel, notice: string | null): void {
    const meta = $('meta');
    meta.classList.toggle('hidden', m.meta === null);
    const app = notice ?? m.meta?.app ?? '';
    put('app', app, () => {
      $('app-name').textContent = app;
      $('meta-app').style.visibility = app ? '' : 'hidden';
    });
    const word = m.meta?.word ?? '';
    put('word', word, () => {
      $('word').textContent = word;
      const icon = $('word-icon');
      icon.parentElement?.classList.toggle('anim', word === 'Playing');
      if (word === 'Playing') {
        icon.style.width = icon.style.height = '16px';
        icon.innerHTML = eqSvg(16, dpr());
      } else setIcon(icon, word === 'Paused' ? 'pause' : null, 16);
    });
    const title = $('title');
    title.textContent = m.title;
    title.classList.toggle('muted', m.titleMuted);
    const sub = $('sub');
    sub.textContent = m.sub;
    // "Artist · Album": the album goes first when the line is too long.
    if (sub.scrollWidth > sub.clientWidth && m.sub.includes(' · ')) sub.textContent = m.sub.split(' · ')[0];
  }

  function renderProgress(m: PhoneModel): void {
    const p = m.progress;
    const n = progressCells(geo.cw);
    const filled = p.enabled ? filledCells(p.pos, p.dur, n) : 0;
    const bar = $('progress');
    bar.classList.toggle('off', !p.enabled);
    put('cells', `${n}/${filled}`, () => ($('cells').innerHTML = progressSvg(n, filled)));
    const posText = p.enabled ? timeText(p.pos, p.dur) : '-:--';
    const durText = p.enabled ? timeText(p.dur, p.dur) : '-:--';
    put('tpos', posText, () => ($('t-pos').innerHTML = digitsSvg(posText, dpr())));
    put('tdur', durText, () => ($('t-dur').innerHTML = digitsSvg(durText, dpr())));
    bar.setAttribute('aria-valuemax', String(Math.floor(p.dur / 1000)));
    bar.setAttribute('aria-valuenow', String(Math.floor(Math.min(p.pos, p.dur) / 1000)));
    bar.setAttribute('aria-valuetext', p.enabled ? progressValueText(p.pos, p.dur) : 'No track');
  }

  function renderControls(m: PhoneModel): void {
    const t = m.transport;
    for (const id of TRANSPORT) {
      const seek = id === 'seekBack' || id === 'seekFwd';
      $<HTMLButtonElement>(`c-${id}`).disabled = !t.enabled || (seek && !t.seekEnabled);
    }
    const playGlyph = t.playing ? 'pause' : 'play';
    put('play', playGlyph, () => {
      setIcon($('play-glyph'), playGlyph, 32);
      $('c-toggle').setAttribute('aria-label', t.playing ? 'Pause' : 'Play');
    });
    const v = m.volume;
    $('volume').classList.toggle('off', !v.enabled);
    $<HTMLButtonElement>('c-volDown').disabled = !v.enabled;
    $<HTMLButtonElement>('c-volUp').disabled = !v.enabled;
    const meter = $('meter');
    put('meter', `${v.vol}/${v.volMax}`, () => {
      meter.innerHTML = meterSvg(v.vol, v.volMax);
      meter.hidden = v.volMax === 0;
      meter.setAttribute('aria-valuemax', String(v.volMax));
      meter.setAttribute('aria-valuenow', String(Math.min(v.vol, v.volMax)));
      meter.setAttribute('aria-valuetext', `Volume ${v.vol} of ${v.volMax}`);
    });
  }

  let notice: string | null = null;
  function render(m: PhoneModel): void {
    last = m;
    const chip = $('chip');
    chip.dataset.tone = m.chip.tone;
    put('chip', m.chip.text, () => ($('chip-text').textContent = m.chip.text));
    renderCard(m.card);
    $('art').classList.toggle('no-art', !m.showArt);
    renderText(m, notice);
    renderProgress(m);
    renderControls(m);
  }

  function showArt(step: ArtStep, artId: string | null): void {
    if (step.kind === 'keep') return;
    if (step.kind === 'placeholder') {
      pendingArt = null;
      for (const img of imgs) {
        img.classList.remove('shown');
        img.alt = '';
      }
      return;
    }
    const [front, back] = imgs;
    pendingArt = artId;
    back.onload = () => {
      if (pendingArt !== artId) return;
      back.alt = 'Album art';
      back.classList.add('shown');
      front.classList.remove('shown');
      front.alt = '';
      imgs = [back, front];
    };
    back.onerror = () => {
      if (pendingArt === artId) deps.onArtError(artId);
    };
    back.src = step.url;
  }

  function wireVolume(id: 'volDown' | 'volUp'): void {
    const btn = $<HTMLButtonElement>(`c-${id}`);
    let timer: ReturnType<typeof setInterval> | null = null;
    let steps = 0;
    let fromPointer = false;
    const stop = (): void => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const step = (): void => {
      if (btn.disabled || steps >= deps.phone.volumeHoldMaxSteps) return stop();
      steps += 1;
      flash(btn, deps.phone.pressFlashMs);
      deps.onControl(id);
    };
    btn.addEventListener('pointerdown', () => {
      fromPointer = true;
      steps = 0;
      stop();
      step();
      timer = setInterval(step, deps.phone.volumeHoldRepeatMs);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, stop);
    btn.addEventListener('click', () => {
      if (fromPointer) {
        fromPointer = false;
        return;
      }
      steps = 0;
      step();
    });
  }

  for (const id of TRANSPORT) {
    const btn = $<HTMLButtonElement>(`c-${id}`);
    btn.addEventListener('click', () => {
      flash(btn, deps.phone.pressFlashMs);
      deps.onControl(id);
    });
  }
  wireVolume('volDown');
  wireVolume('volUp');
  $('chip').addEventListener('click', () => deps.onOpenSettings(false));
  $('gear').addEventListener('click', () => deps.onOpenSettings(false));
  $('card-check').addEventListener('click', () => deps.onCheckNow());
  $('card-settings').addEventListener('click', () => deps.onOpenSettings(last?.card === 'pair'));
  window.addEventListener('resize', layout);
  layout();

  return {
    render,
    showArt,
    /** Meta-row notice (e.g. "Can't seek in this app"); null = the app name again. */
    setNotice(text: string | null): void {
      notice = text;
      if (last) render(last);
    },
  };
}

export type NowPlaying = ReturnType<typeof mountNowPlaying>;
