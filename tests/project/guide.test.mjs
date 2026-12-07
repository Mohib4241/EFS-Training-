import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import { MACHINE_IDS, STORAGE_KEYS } from '../../Custom-Script/Utils/Constants.js';
import { clipKey, clipText, findClip, hashText } from '../../Custom-Script/Components/Shared/GuideAudio.js';
import Narrator, { GUIDE_LANGUAGE_EVENT, soundPreference, speechChunks, voiceForLanguage } from '../../Custom-Script/Components/Shared/Narrator.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import GuideTour from '../../Custom-Script/Components/Shared/GuideTour.js';
import Guide from '../../Custom-Script/Components/Shared/Guide.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host"></div><canvas id="stage" data-guide-target="canvas"></canvas></body>'); });
after(() => dom.close());
afterEach(() => { dom.window.document.querySelectorAll('.guide-spotlight').forEach((node) => node.remove()); });

const readJson = async (path) => JSON.parse(await readFile(new URL(path, MACHINE_DATA), 'utf8'));
const audioIndex = await readJson('Guide/audio-index.json');

// ---- fakes -----------------------------------------------------------------
const VOICES = [
  { name: 'Daniel', lang: 'en-GB', localService: true },
  { name: 'Lekha', lang: 'hi-IN', localService: true },
];

function fakeSpeech({ voices = VOICES, autoEnd = true } = {}) {
  const spoken = [];
  const synth = {
    spoken, cancels: 0, listeners: 0,
    getVoices: () => voices,
    speak(utterance) {
      spoken.push(utterance);
      if (autoEnd) {
        queueMicrotask(() => { utterance.onstart?.(); utterance.onend?.(); });
      }
    },
    cancel() { this.cancels += 1; },
    resume() {},
    addEventListener() { this.listeners += 1; },
    removeEventListener() { this.listeners -= 1; },
  };
  class Utterance { constructor(text) { this.text = text; } }
  return { synth, Utterance };
}

function fakeAudio() {
  const players = [];
  class Audio {
    constructor() { players.push(this); this.paused = true; }
    play() { this.paused = false; queueMicrotask(() => { this.onplaying?.(); this.onended?.(); }); return Promise.resolve(); }
    pause() { this.paused = true; }
    removeAttribute() {}
    load() {}
  }
  return { Audio, players };
}

class MemoryStorage {
  constructor(initial = {}) { this.map = new Map(Object.entries(initial)); }
  getItem(key) { return this.map.get(key) ?? null; }
  setItem(key, value) { this.map.set(key, value); }
}

const blockedStorage = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

// ---- recordings --------------------------------------------------------------
test('guide cards of the real fixtures find their recorded clip; the coverage is reported', async () => {
  const report = [];
  const missing = [];
  let found = 0;
  let total = 0;
  for (const id of MACHINE_IDS) {
    const dto = await readJson(`Guide/${id}.json`);
    for (const kind of ['guide', 'page', 'machine']) {
      for (const language of ['english', 'hinglish']) {
        const frames = dto.frames[kind][language];
        const hits = frames.filter((frame) => findClip(audioIndex, language, frame));
        total += 1;
        if (hits.length === frames.length) {
          found += 1;
        } else {
          missing.push(`${id}/${kind}/${language} ${hits.length}/${frames.length}`);
        }
        report.push(`${id}/${kind}/${language}: ${hits.length}/${frames.length}`);
      }
    }
  }
  assert.equal(total, 54);
  console.warn(`Recorded clips: ${found} of ${total} (machine x kind x language) fully recorded. Missing: ${missing.length ? missing.join(', ') : 'none'}`);
  assert.deepEqual(missing, [], 'every guide card should have its recording');
});

test('the index points at real files and the clip key is language plus the hash of the exact words', async () => {
  const files = new Set(await readdir(new URL('../../Assets/Audio/', import.meta.url)));
  Object.entries(audioIndex).forEach(([key, address]) => {
    assert.equal(address, `/Assets/Audio/${key}.mp3`);
    assert.ok(files.has(`${key}.mp3`), `${key}.mp3 exists`);
  });
  const frame = { title: 'A', caption: 'B', audioHi: 'नमस्ते' };
  assert.equal(clipText('english', frame), 'A. B');
  assert.equal(clipText('hinglish', frame), 'नमस्ते');
  assert.equal(clipKey('english', 'A. B'), `en-${hashText('A. B')}`);
  assert.match(clipKey('hinglish', 'x'), /^hi-[0-9a-f]{17}$/);
});

test('words that were changed have no recording, so the browser voice is used', async () => {
  const dto = await readJson('Guide/megger.json');
  const frame = { ...dto.frames.guide.english[0], caption: `${dto.frames.guide.english[0].caption} Extra.` };
  assert.equal(findClip(audioIndex, 'english', frame), null);
  assert.equal(findClip(null, 'english', dto.frames.guide.english[0]), null);
  assert.equal(findClip(audioIndex, 'hinglish', { title: 'x', caption: 'y' }), null);
});

// ---- narrator ----------------------------------------------------------------
test('the voice is on and English by default, and off only after the learner turned it off', () => {
  const { synth, Utterance } = fakeSpeech();
  const fresh = new Narrator({ synth, Utterance, storage: new MemoryStorage() });
  assert.equal(fresh.enabled, true);
  assert.equal(fresh.language, 'english');
  fresh.destroy();
  const off = new Narrator({ synth, Utterance, storage: new MemoryStorage({ [STORAGE_KEYS.guideSound]: 'off' }) });
  assert.equal(off.enabled, false);
  off.destroy();
  const hinglish = new Narrator({ synth, Utterance, storage: new MemoryStorage({ [STORAGE_KEYS.guideLanguage]: 'hinglish' }) });
  assert.equal(hinglish.language, 'hinglish');
  hinglish.destroy();
});

test('turning sound off or choosing a language is remembered', () => {
  const { synth, Utterance } = fakeSpeech();
  const storage = new MemoryStorage();
  const narrator = new Narrator({ synth, Utterance, storage });
  narrator.setEnabled(false);
  narrator.setLanguage('hinglish');
  assert.equal(storage.getItem(STORAGE_KEYS.guideSound), 'off');
  assert.equal(storage.getItem(STORAGE_KEYS.guideLanguage), 'hinglish');
  assert.throws(() => narrator.setLanguage('french'), RangeError);
  narrator.destroy();
});

test('blocked storage does not break the voice: it stays on in English and choices still work for this visit', () => {
  const { synth, Utterance } = fakeSpeech();
  assert.equal(soundPreference(blockedStorage), true);
  const narrator = new Narrator({ synth, Utterance, storage: blockedStorage });
  assert.equal(narrator.enabled, true);
  assert.equal(narrator.language, 'english');
  assert.doesNotThrow(() => narrator.setEnabled(false));
  assert.equal(narrator.enabled, false);
  assert.doesNotThrow(() => narrator.setLanguage('hinglish'));
  assert.equal(narrator.language, 'hinglish');
  narrator.destroy();
});

test('a browser that cannot speak leaves the guide silent but working', () => {
  const narrator = new Narrator({ synth: null, Utterance: null, storage: new MemoryStorage() });
  assert.equal(narrator.supported, false);
  assert.equal(narrator.enabled, false);
  let done = null;
  assert.equal(narrator.speak('Hello', { onDone: (ok) => { done = ok; } }), false);
  assert.equal(done, true);
  narrator.destroy();
});

test('Hinglish part names are spoken in English, in an English voice', async () => {
  const { synth, Utterance } = fakeSpeech();
  const narrator = new Narrator({ synth, Utterance, storage: new MemoryStorage({ [STORAGE_KEYS.guideLanguage]: 'hinglish' }) });
  assert.equal(narrator.language, 'hinglish');
  narrator.speak('Carbon brush', { kind: 'part' });
  await tick();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'Carbon brush');
  assert.match(synth.spoken[0].lang, /^en/);
  assert.match(synth.spoken[0].voice.lang, /^en/);
  narrator.destroy();
});

test('a Hinglish guide card without a recording uses the Hindi voice and its Hindi words when the device has one', async () => {
  const { synth, Utterance } = fakeSpeech();
  const narrator = new Narrator({ synth, Utterance, storage: new MemoryStorage({ [STORAGE_KEYS.guideLanguage]: 'hinglish' }) });
  narrator.speak('View inside dabao.', { kind: 'guide', spokenHi: 'View inside दबाओ।' });
  await tick();
  assert.equal(synth.spoken[0].voice.lang, 'hi-IN');
  assert.equal(synth.spoken[0].text, 'View inside दबाओ।');
  narrator.destroy();
});

test('a recorded clip is played instead of the browser voice; maintenance steps never use a clip', async () => {
  const { synth, Utterance } = fakeSpeech();
  const { Audio, players } = fakeAudio();
  const narrator = new Narrator({ synth, Utterance, Audio, storage: new MemoryStorage() });
  let done = null;
  narrator.speak('Card words.', { kind: 'guide', clip: '/Assets/Audio/en-x.mp3', onDone: (ok) => { done = ok; } });
  await tick();
  assert.equal(players.length, 1);
  assert.equal(players[0].src, '/Assets/Audio/en-x.mp3');
  assert.equal(synth.spoken.length, 0);
  assert.equal(done, true);
  narrator.speak('Remove the filter.', { kind: 'step', clip: '/Assets/Audio/en-x.mp3' });
  await tick();
  assert.equal(synth.spoken.length, 1);
  assert.equal(players.length, 1);
  narrator.destroy();
});

test('a clip that cannot play falls back to the browser voice', async () => {
  const { synth, Utterance } = fakeSpeech();
  class BrokenAudio {
    play() { queueMicrotask(() => this.onerror?.()); return Promise.resolve(); }
    pause() {}
  }
  const narrator = new Narrator({ synth, Utterance, Audio: BrokenAudio, storage: new MemoryStorage() });
  narrator.speak('Card words.', { kind: 'guide', clip: '/Assets/Audio/missing.mp3' });
  await tick();
  assert.equal(synth.spoken[0].text, 'Card words.');
  narrator.destroy();
});

test('long text is split for speech but never inside a word', () => {
  const sentence = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
  const text = `${sentence}. Short one. Another short one! ${sentence}`;
  const chunks = speechChunks(text);
  assert.ok(chunks.length > 3);
  const original = new Set(text.replace(/[.!]/g, '').split(/\s+/));
  chunks.forEach((chunk) => {
    assert.ok(chunk.length <= 180, `chunk fits: ${chunk.length}`);
    chunk.replace(/[.!]/g, '').split(/\s+/).forEach((word) => assert.ok(original.has(word), `whole word: ${word}`));
  });
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
  assert.deepEqual(speechChunks('   '), []);
  assert.deepEqual(speechChunks('Hello there.'), ['Hello there.']);
  const longWord = 'x'.repeat(300);
  assert.deepEqual(speechChunks(longWord), [longWord]);
});

test('voice choice: British English first for English, Hindi first for Hinglish', () => {
  const voices = [{ lang: 'en-US', localService: true }, { lang: 'en-GB', localService: false }, { lang: 'hi-IN', localService: false }];
  assert.equal(voiceForLanguage(voices, 'english').lang, 'en-GB');
  assert.equal(voiceForLanguage(voices, 'hinglish').lang, 'hi-IN');
  assert.equal(voiceForLanguage([], 'english'), null);
});

test('stop silences the voice at once and tells the caller it was cut off', async () => {
  const { synth, Utterance } = fakeSpeech({ autoEnd: false });
  const narrator = new Narrator({ synth, Utterance, storage: new MemoryStorage() });
  let done = 'unset';
  narrator.speak('A long enough sentence to say.', { onDone: (ok) => { done = ok; } });
  const before = synth.cancels;
  narrator.stop();
  assert.equal(done, false);
  assert.ok(synth.cancels > before);
  assert.equal(narrator.speaking, false);
  narrator.destroy();
});

test('the voice stops when the page is hidden', () => {
  const { synth, Utterance } = fakeSpeech({ autoEnd: false });
  const narrator = new Narrator({ synth, Utterance, storage: new MemoryStorage() });
  narrator.speak('Something to say.');
  const before = synth.cancels;
  Object.defineProperty(dom.window.document, 'hidden', { configurable: true, get: () => true });
  dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  Object.defineProperty(dom.window.document, 'hidden', { configurable: true, get: () => false });
  assert.ok(synth.cancels > before);
  narrator.destroy();
});

// ---- tour --------------------------------------------------------------------
const FRAMES = [
  { id: 'a', target: 'canvas', title: 'One', caption: 'First step.', duration: 5200 },
  { id: 'b', target: 'canvas', title: 'Two', caption: 'Second step.', duration: 5200 },
  { id: 'c', target: 'canvas', title: 'Three', caption: 'Third step.', duration: 5200 },
];

function makeTour({ enabled = false } = {}) {
  const lifecycle = new Lifecycle();
  const { synth, Utterance } = fakeSpeech();
  const narrator = new Narrator({ synth, Utterance, lifecycle, storage: new MemoryStorage({ [STORAGE_KEYS.guideSound]: enabled ? 'on' : 'off' }) });
  const calls = [];
  const ends = [];
  const tour = new GuideTour({ lifecycle, narrator, onFrame: (frame, phase) => calls.push(`${frame.id}:${phase}`), onEnd: (info) => ends.push(info) });
  return { lifecycle, narrator, tour, calls, ends };
}

test('the tour moves next and previous, and ends after the last step', () => {
  const { tour, calls, ends, lifecycle } = makeTour();
  assert.equal(tour.start({ frames: FRAMES }), true);
  assert.equal(tour.index, 0);
  assert.equal(tour.previous(), false);
  assert.equal(tour.next(), true);
  assert.equal(tour.frame.id, 'b');
  assert.equal(tour.previous(), true);
  assert.equal(tour.frame.id, 'a');
  tour.next();
  tour.next();
  assert.equal(tour.frame.id, 'c');
  tour.next();
  assert.equal(tour.active, false);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].completed, true);
  assert.ok(calls.includes('a:start') && calls.includes('c:start'));
  lifecycle.destroy();
});

test('stop and Escape end the tour; Escape does nothing when no tour is playing', () => {
  const { tour, ends, lifecycle } = makeTour();
  const press = () => dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  press();
  assert.equal(ends.length, 0);
  tour.start({ frames: FRAMES });
  press();
  assert.equal(tour.active, false);
  assert.equal(ends[0].completed, false);
  tour.start({ frames: FRAMES });
  assert.equal(tour.stop(), true);
  assert.equal(tour.stop(), false);
  assert.equal(ends.length, 2);
  lifecycle.destroy();
});

test('touching the page outside the guide ends it and leaves the machine as it is', () => {
  const { tour, ends, lifecycle } = makeTour();
  tour.start({ frames: FRAMES });
  dom.window.document.getElementById('stage').dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
  assert.equal(tour.active, false);
  assert.equal(ends[0].interacted, true);
  lifecycle.destroy();
});

test('the ring is placed over the named element, and a missing target falls back to the canvas', async () => {
  const { tour, lifecycle } = makeTour();
  const stage = dom.window.document.getElementById('stage');
  stage.getBoundingClientRect = () => ({ left: 100, top: 80, width: 200, height: 120 });
  tour.start({ frames: [{ ...FRAMES[0], target: 'nowhere' }] });
  await new Promise((resolve) => dom.window.requestAnimationFrame(resolve));
  await tick();
  assert.equal(tour.ring.hasAttribute('hidden'), false);
  assert.equal(tour.ring.style.left, '95px');
  assert.equal(tour.ring.style.width, '210px');
  tour.stop();
  assert.equal(tour.ring.hasAttribute('hidden'), true);
  lifecycle.destroy();
});

test('without sound a step is shown, then its action is allowed, then the guide moves on by itself', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { tour, calls, lifecycle } = makeTour({ enabled: false });
  tour.start({ frames: FRAMES });
  assert.deepEqual(calls, ['a:start']);
  t.mock.timers.tick(3200);
  assert.deepEqual(calls, ['a:start', 'a:spoken']);
  t.mock.timers.tick(3000);
  t.mock.timers.tick(500);
  assert.equal(tour.index, 1);
  assert.equal(calls.at(-1), 'b:start');
  lifecycle.destroy();
  t.mock.timers.reset();
});

test('the tour reads each step aloud and acts only after the words are finished', async () => {
  const { tour, calls, lifecycle, narrator } = makeTour({ enabled: true });
  tour.start({ frames: FRAMES });
  assert.deepEqual(calls, ['a:start']);
  await tick();
  assert.equal(calls.includes('a:spoken'), true);
  assert.equal(narrator.lastSpeech.text, 'One. First step.');
  lifecycle.destroy();
});

test('a language change keeps the step and says the new words', () => {
  const { tour, lifecycle } = makeTour();
  tour.start({ frames: FRAMES, index: 1 });
  tour.setFrames(FRAMES.map((frame) => ({ ...frame, title: `${frame.title} hi` })), 'hinglish');
  assert.equal(tour.index, 1);
  assert.equal(tour.frame.title, 'Two hi');
  assert.equal(tour.start({ frames: [] }), false);
  lifecycle.destroy();
});

// ---- Guide component ---------------------------------------------------------
async function makeGuide(options = {}) {
  const { synth, Utterance } = fakeSpeech();
  const machine = await readJson('Machines/megger.json');
  const dto = await readJson('Guide/megger.json');
  const frames = [];
  const guide = new Guide({
    machine,
    ctx: { data: { getGuide: async () => dto } },
    $host: dom.$('#host'),
    audioIndex,
    onFrame: (frame, phase) => frames.push(`${frame.id}:${phase}`),
    narrator: { synth, Utterance, storage: new MemoryStorage() },
    ...options,
  });
  await guide.mount();
  return { guide, synth, frames, machine };
}

test('the toolbar has Machine Guide, Page Guide, Guide, sound and language, all real buttons', async () => {
  const { guide } = await makeGuide();
  const labels = dom.$('#host .guide-button').map((_i, node) => node.textContent.trim()).get();
  assert.deepEqual(labels.slice(0, 3), ['Machine Guide', 'Page Guide', 'Guide']);
  assert.equal(dom.$('#host button[data-guide-command="sound"]').attr('aria-pressed'), 'true');
  assert.equal(dom.$('#host select option').length, 2);
  assert.equal(dom.$('#host [data-guide-command="stop"]').prop('hidden'), true);
  guide.destroy();
  assert.equal(dom.$('#host').children().length, 0);
});

test('Guide plays a guide: it uses the recording for the card and shows stop/next/previous while playing', async () => {
  const { guide, synth, frames } = await makeGuide();
  assert.equal(guide.startGuide('guide'), true);
  assert.equal(dom.$('#host [data-guide-command="stop"]').prop('hidden'), false);
  assert.equal(dom.$('#host [data-guide-command="start-guide"]').attr('aria-pressed'), 'true');
  assert.equal(frames[0], 'inside:start');
  dom.$('#host [data-guide-command="next"]').trigger('click');
  assert.equal(frames.at(-1), 'point:start');
  dom.$('#host [data-guide-command="previous"]').trigger('click');
  assert.equal(frames.at(-1), 'inside:start');
  dom.$('#host [data-guide-command="stop"]').trigger('click');
  assert.equal(guide.tour.active, false);
  assert.equal(dom.$('#host [data-guide-command="stop"]').prop('hidden'), true);
  assert.ok(synth.cancels > 0);
  guide.destroy();
});

test('choosing Hinglish changes the guide words and tells other listeners through the document event', async () => {
  const { guide } = await makeGuide();
  const heard = [];
  const lifecycle = new Lifecycle();
  lifecycle.listen(dom.window.document, GUIDE_LANGUAGE_EVENT, (event) => heard.push(event.detail.language));
  guide.startGuide('guide');
  dom.$('#host select').val('hinglish').trigger('change');
  assert.equal(guide.language, 'hinglish');
  assert.deepEqual(heard, ['hinglish']);
  assert.match(guide.tour.frame.caption, /dabao/);
  // another component announcing a language is followed too
  dom.window.document.dispatchEvent(new dom.window.CustomEvent(GUIDE_LANGUAGE_EVENT, { detail: { language: 'english' } }));
  assert.equal(guide.language, 'english');
  assert.equal(dom.$('#host select').val(), 'english');
  lifecycle.destroy();
  guide.destroy();
});

test('pointing at a part says its plain English name, also in Hinglish, and a guide is never talked over', async () => {
  const { guide, synth, machine } = await makeGuide();
  guide.setLanguage('hinglish');
  const part = machine.parts[0];
  dom.$('#host').append(`<button id="p" data-part="${part.id}">x</button>`);
  dom.$('#p').trigger('mouseover');
  await new Promise((resolve) => setTimeout(resolve, 140));
  assert.equal(synth.spoken.at(-1).text, part.name);
  assert.match(synth.spoken.at(-1).lang, /^en/);
  const count = synth.spoken.length;
  guide.startGuide('guide');
  assert.equal(guide.speakPart(machine.parts[1].id), false);
  assert.equal(guide.speakStep('Remove the filter.'), false);
  guide.stopGuide();
  assert.equal(guide.speakStep('Remove the filter.'), true);
  assert.ok(synth.spoken.length >= count);
  guide.destroy();
});

test('destroy leaves no listener, no speech and no ring behind', async () => {
  const { guide, synth } = await makeGuide();
  guide.startGuide('guide');
  assert.ok(guide.lifecycle.listenerCount() > 0);
  assert.equal(dom.window.document.querySelectorAll('.guide-spotlight').length, 1);
  const before = synth.cancels;
  guide.destroy();
  assert.equal(guide.lifecycle.listenerCount(), 0);
  assert.equal(guide.lifecycle.destroyed, true);
  assert.ok(synth.cancels > before);
  assert.equal(dom.window.document.querySelectorAll('.guide-spotlight').length, 0);
  assert.equal(guide.narrator.enabled, false);
  // nothing reacts any more
  dom.window.document.dispatchEvent(new dom.window.CustomEvent(GUIDE_LANGUAGE_EVENT, { detail: { language: 'hinglish' } }));
  assert.equal(guide.language, 'english');
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
  guide.destroy();
});

test('guide frames missing for a kind disable that button instead of breaking', async () => {
  const dto = { machineId: 'x', languages: ['english', 'hinglish'], frames: { guide: { english: FRAMES, hinglish: FRAMES }, page: { english: [], hinglish: [] }, machine: { english: [], hinglish: [] } } };
  const { guide } = await makeGuide({ guide: dto });
  assert.equal(dom.$('#host [data-guide-command="start-page"]').prop('disabled'), true);
  assert.equal(guide.startGuide('page'), false);
  assert.equal(guide.startGuide('guide'), true);
  guide.destroy();
});
