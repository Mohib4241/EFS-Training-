/**
 * Recorded voice for the Guide (pure functions, no browser needed). Every guide card can have one MP3 per language. A recording
 * is found by a short hash of the exact words it says. If the wording of a card changes, it simply has no recording and the browser
 * voice reads it instead, until the new words are recorded.
 *
 * The index (Data/Guide/audio-index.json) maps clip key -> address, for example { "en-109071629ae6103673": "/Assets/Audio/en-109071629ae6103673.mp3" }.
 * The caller passes the index in; this file never loads anything.
 */
const SEED_A = 0x811c9dc5;
const SEED_B = 0x9e3779b1;

/** Same hash as the reference app: two 32-bit mixes and the text length, in hex. */
export function hashText(text) {
  const value = String(text);
  let a = SEED_A;
  let b = SEED_B;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a ^= code;
    a = Math.imul(a, 16777619);
    b = Math.imul(b ^ code, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0') + value.length.toString(16);
}

/** The words that are recorded for one card: English reads title and caption; Hinglish reads the Devanagari line. */
export function clipText(language, frame) {
  if (!frame) {
    return '';
  }
  return language === 'hinglish' ? frame.audioHi || '' : `${frame.title}. ${frame.caption}`;
}

export const clipKey = (language, text) => `${language === 'hinglish' ? 'hi' : 'en'}-${hashText(text)}`;

/** The address of the recording for this card in this language, or null when there is none. */
export function findClip(index, language, frame) {
  const text = clipText(language, frame);
  if (!text || !index || typeof index !== 'object') {
    return null;
  }
  const address = index[clipKey(language, text)];
  return typeof address === 'string' && address.length > 0 ? address : null;
}
