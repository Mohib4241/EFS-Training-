import Lifecycle from './Lifecycle.js';
import { STORAGE_KEYS } from '../../Utils/Constants.js';

/**
 * The voice of the Guide. It speaks with a recorded MP3 when one is given for the exact words, and with the browser voice
 * otherwise. The voice is ON by default (English); it is off only if the learner turned it off (kept in storage, which may be
 * blocked, so every read and write is wrapped in try/catch).
 *
 *   speak(text, { kind, clip, spokenHi, onDone })   kind: 'part' | 'guide' | 'step'
 *     'part'  the plain English part name, spoken by an English voice even when the guide language is Hinglish
 *     'guide' a guide card: the clip if there is one, else the browser voice
 *     'step'  maintenance step narration: never a clip, browser voice only
 *   onDone(true)  everything was said (or could not be said); onDone(false)  it was cut off by newer speech, stop() or sound off.
 */
export const GUIDE_LANGUAGES = Object.freeze(['english', 'hinglish']);
export const GUIDE_LANGUAGE_EVENT = 'academy-guide-language';
export const CHUNK_LENGTH = 180;
const WATCH_MS = 1500;
const CLIP_WATCH_MS = 4000;
const VOICE_WAIT_MS = 400;
const RETRY_MS = 150;

/**
 * Split text for speech at sentence ends (then at commas, then at spaces). Chromium can stop a long utterance part-way, and a
 * sentence end is a natural place to pause. A piece is never cut inside a word.
 */
export function speechChunks(text, limit = CHUNK_LENGTH) {
  const sentences = String(text).trim().replace(/\s+/g, ' ').match(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g) ?? [];
  const pieces = [];
  sentences.map((sentence) => sentence.trim()).filter(Boolean).forEach((sentence) => {
    if (sentence.length <= limit) {
      pieces.push(sentence);
      return;
    }
    let part = '';
    sentence.split(' ').forEach((word) => {
      if (part && part.length + word.length + 1 > limit) {
        pieces.push(part);
        part = '';
      }
      part += (part ? ' ' : '') + word;
      if (/[,;:]$/.test(word) && part.length > limit * 0.6) {
        pieces.push(part);
        part = '';
      }
    });
    if (part) {
      pieces.push(part);
    }
  });
  // join short neighbours so the voice does not stop after every few words
  const chunks = [];
  pieces.forEach((piece) => {
    const last = chunks.at(-1);
    if (last !== undefined && last.length + piece.length + 1 <= limit * 0.75) {
      chunks[chunks.length - 1] = `${last} ${piece}`;
    } else {
      chunks.push(piece);
    }
  });
  return chunks;
}

/** Choose a voice: English (British first) for English; Hindi first for Hinglish. Local voices are preferred. */
export function voiceForLanguage(voices, language) {
  const local = voices.filter((voice) => voice.localService);
  const patterns = language === 'hinglish' ? [/^hi[-_]/i, /^en[-_]IN$/i, /^en[-_]/i] : [/^en[-_]GB$/i, /^en[-_]/i];
  for (const pattern of patterns) {
    const voice = local.find((item) => pattern.test(item.lang)) ?? voices.find((item) => pattern.test(item.lang));
    if (voice) {
      return voice;
    }
  }
  return null;
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const readStorage = (storage, key) => {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

const writeStorage = (storage, key, value) => {
  try {
    storage?.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

/** Sound is on unless the learner turned it off. */
export const soundPreference = (storage = defaultStorage()) => readStorage(storage, STORAGE_KEYS.guideSound) !== 'off';

export const languagePreference = (storage = defaultStorage()) => {
  const saved = readStorage(storage, STORAGE_KEYS.guideLanguage);
  return GUIDE_LANGUAGES.includes(saved) ? saved : 'english';
};

export default class Narrator {
  #synth;
  #Utterance;
  #Audio;
  #storage;
  #lifecycle;
  #ownsLifecycle;
  #onStatus;
  #supported;
  #enabled = false;
  #language = 'english';
  #token = 0;
  #current = null;
  #player = null;
  #timer = null;
  #watch = null;
  #activeDone = null;
  #pending = null;
  #blocked = false;
  #destroyed = false;
  #lastKey = null;
  #lastSpeech = null;

  /**
   * @param {object} [options]
   * @param {object} [options.synth]       speech synthesis (default: the browser's)
   * @param {Function} [options.Utterance] utterance class (default: the browser's)
   * @param {Function} [options.Audio]     audio class for recordings (default: the browser's)
   * @param {Storage} [options.storage]    where the sound and language choices are kept (default: localStorage)
   * @param {Lifecycle} [options.lifecycle] things started here are registered on it; a private one is made if missing
   * @param {(text: string) => void} [options.onStatus] short status text for a live region
   */
  constructor({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance, Audio = globalThis.Audio, storage, lifecycle, onStatus = () => {} } = {}) {
    this.#synth = synth ?? null;
    this.#Utterance = Utterance ?? null;
    this.#Audio = Audio ?? null;
    this.#storage = storage === undefined ? defaultStorage() : storage;
    this.#ownsLifecycle = !lifecycle;
    this.#lifecycle = lifecycle ?? new Lifecycle();
    this.#onStatus = onStatus;
    this.#supported = Boolean(this.#synth && this.#Utterance);
    this.#language = languagePreference(this.#storage);
    this.#enabled = this.#supported && soundPreference(this.#storage);
    if (this.#supported) {
      try {
        this.#synth.getVoices?.(); // asking once makes Chromium start loading the list now
      } catch {
        // a browser without a voice list still speaks with its default voice
      }
    }
    if (typeof document !== 'undefined') {
      this.#lifecycle.listen(document, 'visibilitychange', () => {
        if (document.hidden) {
          this.stop();
        }
      });
    }
    this.#lifecycle.add(() => this.#release());
  }

  get supported() {
    return this.#supported;
  }

  get enabled() {
    return this.#enabled;
  }

  get language() {
    return this.#language;
  }

  get blocked() {
    return this.#blocked;
  }

  get pending() {
    return this.#pending !== null;
  }

  get lastKey() {
    return this.#lastKey;
  }

  /** True while something is being said. */
  get speaking() {
    return this.#current !== null || this.#activeDone !== null || this.#timer !== null;
  }

  /** What was asked last (for the status line and tests): { text, kind, voiceLang, clip }. */
  get lastSpeech() {
    return this.#lastSpeech;
  }

  /** Turn the voice on or off, and remember the choice. Returns the real state (always off if the browser cannot speak). */
  setEnabled(value, { persist = true } = {}) {
    this.#enabled = Boolean(value) && this.#supported;
    this.stop();
    if (persist && this.#supported) {
      writeStorage(this.#storage, STORAGE_KEYS.guideSound, this.#enabled ? 'on' : 'off');
    }
    if (this.#enabled) {
      this.#voices();
    } else {
      this.#setBlocked(false);
    }
    this.#status(!this.#supported ? 'Voice unavailable in this browser. The visual guide still works.' : this.#enabled ? 'Sound on' : 'Sound off');
    return this.#enabled;
  }

  setLanguage(value, { persist = true } = {}) {
    if (!GUIDE_LANGUAGES.includes(value)) {
      throw new RangeError('Unknown guide language');
    }
    this.stop();
    this.#language = value;
    if (persist) {
      writeStorage(this.#storage, STORAGE_KEYS.guideLanguage, value);
    }
    return value;
  }

  /** Speak. Returns true when speech started or was queued; false when the voice is off or unsupported (onDone(true) is then called). */
  speak(text, { kind = 'guide', clip = null, spokenHi = null, onDone = null } = {}) {
    const explicit = typeof onDone === 'function';
    const callback = explicit ? onDone : () => {};
    const words = String(text ?? '').trim();
    if (this.#destroyed || !this.#enabled || !this.#supported || words === '') {
      callback(true);
      return false;
    }
    this.stop();
    const run = this.#token;
    // part names are always plain English; guide cards follow the guide language; steps are English text
    const tongue = kind === 'guide' ? this.#language : 'english';
    const recording = kind === 'guide' ? clip : null;
    this.#lastKey = `${kind}:${words}`;
    this.#lastSpeech = { text: words, kind, voiceLang: null, clip: recording };
    const finish = (ok) => {
      if (this.#activeDone === callback) {
        this.#activeDone = null;
      }
      callback(ok);
    };
    if (explicit) {
      this.#activeDone = callback;
    }
    const request = { text: words, kind, clip, spokenHi, onDone: callback, explicit };
    if (recording && this.#Audio) {
      return this.#playClip(run, request, tongue, finish);
    }
    this.#speakWithVoice(run, request, tongue, finish);
    return true;
  }

  /** Stop at once: recording, browser voice, waiting timers. Pending callbacks get onDone(false). */
  stop() {
    this.#token += 1;
    const player = this.#player;
    if (player) {
      player.onended = null;
      player.onerror = null;
      player.onplaying = null;
      try {
        player.pause();
      } catch {
        // an audio element that cannot pause is already silent
      }
    }
    this.#clearTimer();
    this.#clearWatch();
    this.#current = null;
    if (this.#supported) {
      try {
        this.#synth.cancel();
      } catch {
        // nothing is being spoken
      }
    }
    const active = this.#activeDone;
    const pending = this.#pending;
    this.#activeDone = null;
    this.#pending = null;
    this.#lastKey = null;
    active?.(false);
    pending?.onDone(false);
  }

  /** After a click or key press the browser allows sound: say what was held back. */
  retryBlocked() {
    if (!this.#pending || !this.#enabled || !this.#supported) {
      return false;
    }
    const { text, kind, clip, spokenHi, onDone } = this.#pending;
    this.#pending = null;
    return this.speak(text, { kind, clip, spokenHi, onDone });
  }

  /** Stop everything and release the audio element and voice. The narrator cannot speak afterwards. */
  destroy() {
    if (this.#destroyed) {
      return;
    }
    if (this.#ownsLifecycle) {
      this.#lifecycle.destroy();
    } else {
      this.#release();
    }
  }

  #release() {
    if (this.#destroyed) {
      return;
    }
    this.stop();
    this.#destroyed = true;
    this.#enabled = false;
    if (this.#player) {
      try {
        this.#player.removeAttribute?.('src');
        this.#player.load?.();
      } catch {
        // the element goes away with the page
      }
    }
    this.#player = null;
  }

  #status(text) {
    this.#onStatus(text);
  }

  #setBlocked(value) {
    this.#blocked = value;
  }

  #clearTimer() {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  #clearWatch() {
    if (this.#watch !== null) {
      clearTimeout(this.#watch);
      this.#watch = null;
    }
  }

  #voices() {
    try {
      return this.#synth?.getVoices?.() ?? [];
    } catch {
      return [];
    }
  }

  #playClip(run, request, tongue, finish) {
    const audio = this.#player ?? new this.#Audio();
    this.#player = audio;
    let began = false;
    const unavailable = () => {
      if (run !== this.#token || began) {
        return;
      }
      began = true;
      this.#clearWatch();
      this.#speakWithVoice(run, request, tongue, finish);
    };
    audio.onplaying = () => {
      began = true;
      this.#clearWatch();
      this.#setBlocked(false);
      this.#status('Speaking');
    };
    audio.onended = () => {
      if (run === this.#token) {
        this.#status('Ready');
        finish(true);
      }
    };
    audio.onerror = unavailable;
    this.#status('Preparing voice');
    try {
      audio.src = request.clip;
      const played = audio.play();
      played?.catch?.((error) => {
        if (run !== this.#token) {
          return;
        }
        if (error?.name === 'NotAllowedError') {
          this.#hold(request);
          return;
        }
        unavailable();
      });
    } catch {
      unavailable();
      return true;
    }
    // a recording that never starts (slow or broken connection) is replaced by the browser voice
    this.#clearWatch();
    this.#watch = setTimeout(() => {
      this.#watch = null;
      unavailable();
    }, CLIP_WATCH_MS);
    return true;
  }

  #hold(request) {
    this.#activeDone = null;
    this.#pending = request.explicit ? request : { ...request, onDone: () => {} };
    this.#setBlocked(true);
    this.#status('Sound is on. The voice starts as soon as the browser allows it.');
  }

  #speakWithVoice(run, request, tongue, finish) {
    const begin = (voices) => {
      if (run !== this.#token) {
        return;
      }
      const voice = voiceForLanguage(voices, tongue);
      const useHindi = tongue === 'hinglish' && /^hi[-_]/i.test(voice?.lang ?? '') && Boolean(request.spokenHi);
      const chunks = speechChunks(useHindi ? request.spokenHi : request.text);
      const lang = voice?.lang ?? (tongue === 'hinglish' ? 'en-IN' : 'en-GB');
      if (this.#lastSpeech) {
        this.#lastSpeech.voiceLang = lang;
      }
      this.#speakChunks(run, chunks, voice, lang, request, finish);
    };
    const list = this.#voices();
    if (list.length > 0 || !this.#synth.addEventListener) {
      begin(list);
      return;
    }
    // Chromium fills the voice list asynchronously: wait briefly once for it.
    let settled = false;
    const ready = () => {
      if (settled) {
        return;
      }
      settled = true;
      this.#synth.removeEventListener('voiceschanged', ready);
      this.#clearTimer();
      begin(this.#voices());
    };
    this.#synth.addEventListener('voiceschanged', ready);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      ready();
    }, VOICE_WAIT_MS);
  }

  #speakChunks(run, chunks, voice, lang, request, finish) {
    let index = 0;
    const next = () => {
      if (run !== this.#token || !this.#enabled) {
        return;
      }
      if (index >= chunks.length) {
        this.#current = null;
        this.#clearWatch();
        this.#status('Ready');
        finish(true);
        return;
      }
      utter(chunks[index], 0);
      index += 1;
    };
    const utter = (chunk, attempt) => {
      const utterance = new this.#Utterance(chunk);
      this.#current = utterance;
      let started = false;
      utterance.lang = lang;
      utterance.rate = 0.96;
      utterance.voice = voice;
      utterance.onstart = () => {
        started = true;
        this.#clearWatch();
        this.#setBlocked(false);
        if (run === this.#token) {
          this.#status('Speaking');
        }
      };
      utterance.onend = () => {
        if (this.#current === utterance) {
          next();
        }
      };
      utterance.onerror = (event) => {
        if (run !== this.#token || this.#current !== utterance) {
          return;
        }
        this.#current = null;
        if (event?.error === 'not-allowed') {
          this.#hold(request);
          return;
        }
        if (!['canceled', 'interrupted'].includes(event?.error)) {
          this.#status('Audio unavailable. The visual guide still works.');
          finish(true);
        }
      };
      this.#status('Preparing voice');
      try {
        this.#synth.resume?.();
        this.#synth.speak(utterance);
      } catch {
        this.#status('Audio unavailable. The visual guide still works.');
        finish(true);
        return;
      }
      // a browser sometimes swallows a request made right after a cancel: if nothing starts, ask once more
      this.#clearWatch();
      this.#watch = setTimeout(() => {
        this.#watch = null;
        if (run !== this.#token || started || this.#current !== utterance || this.#blocked || attempt >= 2) {
          return;
        }
        try {
          this.#synth.cancel();
        } catch {
          // nothing to cancel
        }
        this.#current = null;
        this.#timer = setTimeout(() => {
          this.#timer = null;
          if (run === this.#token) {
            utter(chunk, attempt + 1);
          }
        }, RETRY_MS);
      }, WATCH_MS);
    };
    next();
  }
}
