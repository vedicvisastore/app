/**
 * Devanagari → IAST (International Alphabet of Sanskrit Transliteration), written for VedicVisa so no library
 * is needed (tiny; runs in the import script and when an admin edits a verse's Sanskrit).
 *
 * Rules: every consonant carries an inherent "a" unless a vowel sign or virama follows; anusvara = ṃ,
 * visarga = ḥ, candrabindu = m̐, avagraha = ', danda = |, double danda = ||, ॐ = oṃ, Devanagari digits = 0-9.
 * Anything that isn't Devanagari (spaces, Latin, punctuation) passes through unchanged.
 * Checked against @indic-transliteration/sanscript on all 700 Gita verses (see scripts/import-gita-source.ts).
 */

const VOWELS: Record<string, string> = {
  "अ": "a", "आ": "ā", "इ": "i", "ई": "ī", "उ": "u", "ऊ": "ū", "ऋ": "ṛ", "ॠ": "ṝ", "ऌ": "ḷ", "ॡ": "ḹ",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऍ": "e", "ऑ": "o",
};

const SIGNS: Record<string, string> = {
  "ा": "ā", "ि": "i", "ी": "ī", "ु": "u", "ू": "ū", "ृ": "ṛ", "ॄ": "ṝ", "ॢ": "ḷ", "ॣ": "ḹ",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॅ": "e", "ॉ": "o",
};

const CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ṅ",
  "च": "c", "छ": "ch", "ज": "j", "झ": "jh", "ञ": "ñ",
  "ट": "ṭ", "ठ": "ṭh", "ड": "ḍ", "ढ": "ḍh", "ण": "ṇ",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v",
  "श": "ś", "ष": "ṣ", "स": "s", "ह": "h", "ळ": "ḷ",
  // Precomposed nukta letters (Hindi/Urdu loans; not used in the Gita).
  "क़": "q", "ख़": "x", "ग़": "ġ", "ज़": "z", "ड़": "ṛ", "ढ़": "ṛh", "फ़": "f", "य़": "ẏ",
};

const NUKTA_FORMS: Record<string, string> = { "क": "q", "ख": "x", "ग": "ġ", "ज": "z", "ड": "ṛ", "ढ": "ṛh", "फ": "f", "य": "ẏ" };

const OTHER: Record<string, string> = {
  "ं": "ṃ", "ः": "ḥ", "ँ": "m̐", "ऽ": "'", "ॐ": "oṃ", "।": "|", "॥": "||", "॰": ".",
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

const VIRAMA = "्";
const NUKTA = "़";
const ZW = /[\u200c\u200d]/g;

export function toIast(input: string): string {
  const s = input.normalize("NFC").replace(ZW, "");
  const chars = Array.from(s);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    let cons = CONSONANTS[ch];
    if (cons !== undefined) {
      let j = i + 1;
      if (chars[j] === NUKTA) {
        cons = NUKTA_FORMS[ch] ?? cons;
        j++;
      }
      const next = chars[j];
      if (next === VIRAMA) {
        out += cons;
        i = j;
      } else if (next !== undefined && SIGNS[next] !== undefined) {
        out += cons + SIGNS[next];
        i = j;
      } else {
        out += cons + "a";
        i = j - 1;
      }
      continue;
    }
    if (VOWELS[ch] !== undefined) {
      out += VOWELS[ch];
      continue;
    }
    if (OTHER[ch] !== undefined) {
      out += OTHER[ch];
      continue;
    }
    // A stray vowel sign, virama or nukta (typo in the source): drop the virama/nukta, keep a sign's sound.
    if (SIGNS[ch] !== undefined) {
      out += SIGNS[ch];
      continue;
    }
    if (ch === VIRAMA || ch === NUKTA) continue;
    out += ch;
  }
  return out;
}

/** Devanagari characters that `toIast` doesn't know (an empty list means the text converts cleanly). */
export function unknownDevanagari(input: string): string[] {
  const known = new Set([...Object.keys(VOWELS), ...Object.keys(SIGNS), ...Object.keys(CONSONANTS), ...Object.keys(OTHER), VIRAMA, NUKTA]);
  const bad = new Set<string>();
  for (const ch of Array.from(input.normalize("NFC").replace(ZW, ""))) {
    if (/[\u0900-\u097f]/.test(ch) && !known.has(ch)) bad.add(ch);
  }
  return [...bad];
}
