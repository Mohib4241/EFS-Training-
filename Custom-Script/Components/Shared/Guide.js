import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';
import Narrator, { GUIDE_LANGUAGES, GUIDE_LANGUAGE_EVENT } from './Narrator.js';
import GuideTour from './GuideTour.js';
import { findClip } from './GuideAudio.js';

/**
 * The Guide toolbar of a machine page: Machine Guide, Page Guide, Guide, a sound toggle and an English / Hinglish choice.
 * Built in the page heading (a host marked data-guide-slot) it is the compact form: sound, language and one Guide button that
 * reads "Stop guide" while it plays, with Previous and Next. The numbered tiles over the 3D stage follow the steps.
 * There is no dialogue box. The Guide speaks, rings the element a step is about, and may trigger the action the step names.
 *
 *   const guide = new Guide({ machine, ctx, $host, targets, audioIndex, onFrame });
 *   await guide.mount();         // loads the guide frames (ctx.data.getGuide) and builds the toolbar inside $host
 *   guide.startGuide('guide');   // 'guide' | 'machine' | 'page'
 *   guide.speakPart('rotor');    // the plain English part name
 *   guide.speakStep('Remove the filter.', { onDone });   // maintenance narration (browser voice, never a recording)
 *   guide.destroy();
 */
export const GUIDE_BUTTONS = Object.freeze([
  { kind: 'machine', label: 'Machine Guide' },
  { kind: 'page', label: 'Page Guide' },
  { kind: 'guide', label: 'Guide' },
]);
/** Events the Guide sends on its host, so the page shell can mark the tile a step belongs to without the machine wiring it. */
export const GUIDE_FRAME_EVENT = 'guide-frame';
export const GUIDE_END_EVENT = 'guide-end';
const PART_SELECTOR = '[data-part],[data-hl-part],[data-soft-part]';
const HOVER_MS = 110;
const REPEAT_MS = 2500;

export default class Guide {
  /**
   * @param {object} options
   * @param {object} options.machine  the MachineDto (parts are used for spoken names)
   * @param {object} options.ctx      { data: DataService, ... }; ctx.data.getGuide(machineId) supplies the frames
   * @param {object} options.$host    jQuery element the toolbar is built in
   * @param {Object<string, Element|object|Function>} [options.targets] name -> element, jQuery object or function returning one
   * @param {object} [options.audioIndex]  Data/Guide/audio-index.json (clip key -> address); no index means browser voice only
   * @param {object} [options.guide]       a GuideDto, to skip loading it through ctx.data
   * @param {(frame: object, phase: 'start'|'spoken', kind: string) => void} [options.onFrame]  the machine does the step's action here
   * @param {(kind: string) => void} [options.onTourStart]
   * @param {(info: object) => void} [options.onTourEnd]
   * @param {object} [options.narrator]   synth / Utterance / Audio / storage overrides for the Narrator (tests, special hosts)
   */
  constructor({ machine, ctx, $host, targets = {}, audioIndex = null, guide = null, onFrame = () => {}, onTourStart = () => {}, onTourEnd = () => {}, narrator = {} }) {
    this.machine = machine;
    this.ctx = ctx;
    this.$host = $host;
    this.targets = targets;
    this.audioIndex = audioIndex;
    this.dto = guide;
    this.lifecycle = new Lifecycle();
    this.onFrame = onFrame;
    this.onTourStart = onTourStart;
    this.onTourEnd = onTourEnd;
    this.mounted = false;
    this.destroyed = false;
    this.$toolbar = null;
    this.compact = Boolean($host?.is?.('[data-guide-slot]'));
    this.activeKind = null;
    this.status = '';
    this.lastSaid = { name: null, at: -1e9 };
    this.hoverTimer = null;
    this.narrator = new Narrator({ ...narrator, lifecycle: this.lifecycle, onStatus: (text) => this.setStatus(text) });
    this.tour = new GuideTour({
      lifecycle: this.lifecycle,
      narrator: this.narrator,
      resolveTarget: (name) => this.resolveTarget(name),
      clipFor: (frame, language) => findClip(this.audioIndex, language, frame),
      onFrame: (frame, phase, kind) => {
        this.#announce(GUIDE_FRAME_EVENT, { frame, phase, kind });
        this.onFrame(frame, phase, kind);
      },
      onEnd: (info) => this.tourEnded(info),
    });
  }

  get language() {
    return this.narrator.language;
  }

  /** Load the frames and build the toolbar. Safe to call once. */
  async mount() {
    if (this.mounted || this.destroyed) {
      return this;
    }
    if (!this.dto) {
      this.dto = await this.ctx.data.getGuide(this.machine.id);
    }
    if (this.destroyed) {
      return this;
    }
    if (!this.audioIndex) {
      this.audioIndex = await this.loadAudioIndex();
      if (this.destroyed) {
        return this;
      }
    }
    this.buildDom();
    this.bindEvents();
    this.sync();
    this.mounted = true;
    return this;
  }

  /** The recorded-voice index from the data service; without one (or when it fails) the browser voice reads every card. */
  async loadAudioIndex() {
    const load = this.ctx?.data?.getAudioIndex;
    if (typeof load !== 'function') {
      return null;
    }
    try {
      return await load.call(this.ctx.data);
    } catch (error) {
      console.warn('The recorded voice is unavailable.', error.message);
      return null;
    }
  }

  /** Frames for a kind in the current language ([] if the fixture has none). */
  frames(kind = 'guide', language = this.language) {
    return this.dto?.frames?.[kind]?.[language] ?? [];
  }

  buildDom() {
    const $toolbar = el('div', { class: 'guide-toolbar', 'data-guide-ui': true, role: 'toolbar', 'aria-label': 'Machine guides' });
    const button = (command, label, extra = {}) => el('button', { type: 'button', class: 'guide-button', 'data-guide-command': command, ...extra }, label);
    $toolbar.append(el('button', { type: 'button', class: 'guide-icon', 'data-guide-command': 'sound', 'data-guide-target': 'sound', 'aria-pressed': 'false', 'aria-label': 'Turn sound on' }));
    const $select = el('select', { class: 'guide-language', 'aria-label': 'Guide language' });
    GUIDE_LANGUAGES.forEach((language) => $select.append(el('option', { value: language }, language === 'hinglish' ? 'Hinglish' : 'English')));
    $toolbar.append($select);
    this.buttons().forEach(({ kind, label }) => $toolbar.append(button(`start-${kind}`, label, { 'aria-pressed': 'false' })));
    $toolbar.append(button('previous', 'Previous', { hidden: true, 'aria-label': 'Previous guide step' }));
    $toolbar.append(button('next', 'Next', { hidden: true, 'aria-label': 'Next guide step' }));
    $toolbar.append(button('stop', 'Stop guide', { hidden: true }));
    $toolbar.append(el('span', { class: 'guide-status', role: 'status', 'aria-live': 'polite' }));
    this.$host.append($toolbar);
    this.$toolbar = $toolbar;
    this.lifecycle.add(() => $toolbar.remove());
  }

  /** The start buttons this toolbar shows: all three in a plain host, only "Guide" in the page heading. */
  buttons() {
    return this.compact ? GUIDE_BUTTONS.filter(({ kind }) => kind === 'guide') : GUIDE_BUTTONS;
  }

  #announce(type, detail) {
    this.$host?.get?.(0)?.dispatchEvent(new window.CustomEvent(type, { detail }));
  }

  bindEvents() {
    this.lifecycle.on(this.$toolbar, 'click', '[data-guide-command]', (event) => this.command($(event.currentTarget).attr('data-guide-command')));
    this.lifecycle.on(this.$toolbar, 'change', 'select', (event) => this.setLanguage($(event.currentTarget).val()));
    this.lifecycle.listen(document, GUIDE_LANGUAGE_EVENT, (event) => {
      const language = event.detail?.language;
      if (GUIDE_LANGUAGES.includes(language) && language !== this.language) {
        this.applyLanguage(language);
      }
    });
    // spoken part names: the cursor or keyboard focus resting on a part says its English name
    this.lifecycle.on($(document), 'mouseover focusin', PART_SELECTOR, (event) => this.partEntered($(event.currentTarget)));
    this.lifecycle.on($(document), 'mouseout focusout', PART_SELECTOR, () => this.partLeft());
    // the first click or key press lets the browser play sound: say what was held back
    const unblock = () => {
      if (this.narrator.pending) {
        this.narrator.retryBlocked();
      }
    };
    this.lifecycle.listen(window, 'pointerdown', unblock, true);
    this.lifecycle.listen(window, 'keydown', unblock, true);
    this.lifecycle.listen(window, 'pagehide', () => this.narrator.stop());
    this.lifecycle.add(() => this.clearHover());
  }

  resolveTarget(name) {
    const entry = this.targets?.[name];
    const found = typeof entry === 'function' ? entry() : entry;
    return found?.jquery ? found.get(0) ?? null : found ?? this.$toolbar?.find(`[data-guide-target="${name}"]`).get(0) ?? null;
  }

  command(name) {
    if (name === 'sound') {
      this.narrator.setEnabled(!this.narrator.enabled);
      this.sync();
      this.tour.restep();
    } else if (name === 'stop') {
      this.stopGuide();
    } else if (name === 'next') {
      this.tour.next();
    } else if (name === 'previous') {
      this.tour.previous();
    } else if (name.startsWith('start-')) {
      const kind = name.slice('start-'.length);
      if (this.tour.active && this.activeKind === kind) {
        this.stopGuide();
      } else {
        this.startGuide(kind);
      }
    }
  }

  /** Play a guide. Returns false when the fixture has no frames for this kind and language. */
  startGuide(kind = 'guide') {
    const frames = this.frames(kind);
    if (frames.length === 0) {
      return false;
    }
    this.clearHover();
    this.activeKind = kind;
    const started = this.tour.start({ frames, language: this.language, kind });
    if (started) {
      this.onTourStart(kind);
      this.sync();
    }
    return started;
  }

  stopGuide() {
    return this.tour.stop();
  }

  tourEnded(info) {
    this.activeKind = null;
    this.sync();
    this.#announce(GUIDE_END_EVENT, info ?? {});
    this.onTourEnd(info);
  }

  setLanguage(language) {
    if (!GUIDE_LANGUAGES.includes(language)) {
      return false;
    }
    this.applyLanguage(language);
    document.dispatchEvent(new window.CustomEvent(GUIDE_LANGUAGE_EVENT, { detail: { language } }));
    return true;
  }

  applyLanguage(language) {
    this.narrator.setLanguage(language);
    if (this.tour.active) {
      this.tour.setFrames(this.frames(this.activeKind, language), language);
    }
    this.sync();
  }

  /** Name of a part, said in English (also in Hinglish). Ignored while a guide is playing: the guide's voice is the only one. */
  speakPart(idOrName) {
    if (this.tour.active) {
      return false;
    }
    const part = (this.machine.parts ?? []).find((item) => item.id === idOrName || item.name === idOrName);
    if (!part) {
      return false;
    }
    const now = performance.now();
    if (this.lastSaid.name === part.name && now - this.lastSaid.at < REPEAT_MS) {
      return false;
    }
    this.lastSaid = { name: part.name, at: now };
    return this.narrator.speak(part.name, { kind: 'part' });
  }

  /** Maintenance step narration: browser voice, no recording. Never talks over a guide. */
  speakStep(text, { onDone = null } = {}) {
    if (this.tour.active) {
      return false;
    }
    return this.narrator.speak(text, { kind: 'step', onDone });
  }

  partEntered($part) {
    if (this.tour.active) {
      return;
    }
    const id = $part.attr('data-part') ?? $part.attr('data-hl-part') ?? $part.attr('data-soft-part');
    this.clearHover();
    this.hoverTimer = setTimeout(() => {
      this.hoverTimer = null;
      this.speakPart(id);
    }, HOVER_MS);
  }

  partLeft() {
    this.clearHover();
    this.lastSaid = { name: null, at: -1e9 };
    if (!this.tour.active && this.narrator.speaking) {
      this.narrator.stop();
    }
  }

  clearHover() {
    if (this.hoverTimer !== null) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
  }

  setStatus(text) {
    this.status = text;
    this.$toolbar?.find('.guide-status').text(text);
  }

  /** Paint the toolbar from the narrator and tour state. Cheap and idempotent. */
  sync() {
    if (!this.$toolbar) {
      return;
    }
    const on = this.narrator.enabled;
    const $sound = this.$toolbar.find('[data-guide-command="sound"]');
    $sound.attr('aria-pressed', String(on)).attr('aria-label', on ? 'Turn sound off' : 'Turn sound on').attr('title', on ? 'Turn sound off' : 'Turn sound on').toggleClass('is-on', on);
    $sound.prop('disabled', !this.narrator.supported);
    this.$toolbar.find('select').val(this.language);
    const playing = this.tour.active;
    this.buttons().forEach(({ kind, label }) => {
      const $button = this.$toolbar.find(`[data-guide-command="start-${kind}"]`);
      $button.attr('aria-pressed', String(playing && this.activeKind === kind));
      $button.prop('disabled', this.frames(kind).length === 0);
      if (this.compact) {
        $button.text(playing ? 'Stop guide' : label);
      }
    });
    ['previous', 'next', 'stop'].forEach((command) => this.$toolbar.find(`[data-guide-command="${command}"]`).prop('hidden', !playing || (this.compact && command === 'stop')));
  }

  destroy() {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clearHover();
    this.tour.destroy();
    this.narrator.destroy();
    this.lifecycle.destroy();
    this.mounted = false;
  }
}
