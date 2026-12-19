# Scripture data

## bhagavad-gita.sa.json

The Sanskrit text (Devanagari) of the Bhagavad Gita, one entry per verse, 700 verses in 18 chapters
(47, 72, 43, 42, 29, 47, 30, 28, 34, 42, 55, 20, 34, 27, 20, 24, 28, 78).

- **Source:** Sanskrit Wikisource, https://sa.wikisource.org/wiki/भगवद्गीता (the 18 chapter pages; each
  chapter in the file records the exact page revision it was taken from).
- **Licence:** the verse text itself is public domain. The Wikisource pages are available under the
  Creative Commons Attribution-ShareAlike 4.0 licence, https://creativecommons.org/licenses/by-sa/4.0/.
  **This file is a modified copy of those pages and is shared under the same licence, CC BY-SA 4.0.**
  The licence covers this data file only, not the rest of this repository.
- **Changes made by VedicVisa** (scripts/import-gita-source.ts): kept only the verse text (no commentaries),
  removed page headings, verse numbers and bold marks, kept the speaker line (… उवाच) apart from the verse,
  normalised spacing and dandas, replaced one Latin colon used for a visarga (5.5 "स:" → "सः").
- **Added by VedicVisa:** an unnumbered note at the top of chapter 13, "प्रकृतिं पुरुषं चैव …" (Arjuna's
  question that some editions number 13.1). It is not on the Wikisource page and not counted in the 700.
- **Credit shown on the site:** "Sanskrit text: Wikisource (sa.wikisource.org), CC BY-SA 4.0" with a link to the
  licence, on every Gita page.

Transliteration (IAST) is not in this file: it is generated from the Sanskrit by `src/lib/iast.ts` when the
data is imported (`npx tsx scripts/import-gita.ts`). Translations, word meanings and explanations are written by
VedicVisa and live only in the database.

## Spot check against Heritage IITKanpur (2026-12-19)

20 verses compared by eye with the moolam on https://heritage.iitk.ac.in/SBG (manual reading only; that site's
licence forbids systematic harvesting). Heritage numbers chapter 13 with 35 verses, so our 13.n is their 13.(n+1).

Same: 2.20, 2.47, 2.62, 11.17, 11.32, 11.38, 11.46, 11.48, 13.1, 13.2, 13.13, 13.34, 18.17, 18.61, 18.65, 18.78,
and the 13.0 note.

Differences (none changed in the file; for the owner's review):
| Verse | Wikisource (ours) | Heritage | Kind |
|---|---|---|---|
| 2.7 | धर्मसम्मूढचेताः | धर्मसंमूढचेताः | spelling (म् vs anusvara), same word |
| 2.48 | धनंजय | धनञ्जय | spelling (anusvara vs ञ्), same word |
| 13.22 | उपद्रष्टानुमन्ता | उपद्रष्टाऽनुमन्ता | avagraha shown or not, same reading |
| 18.66 | अहं त्वां सर्वपापेभ्यो | अहं त्वा सर्वपापेभ्यो | **wording**: "त्वा" is the common reading; check before marking verified |
