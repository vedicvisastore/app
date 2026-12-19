import assert from "node:assert/strict";
import { test } from "node:test";
import { toIast, unknownDevanagari } from "./iast";

test("Gita 2.47 in IAST", () => {
  assert.equal(
    toIast("कर्मण्येवाधिकारस्ते मा फलेषु कदाचन ।\nमा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि ॥"),
    "karmaṇyevādhikāraste mā phaleṣu kadācana |\nmā karmaphalaheturbhūrmā te saṅgo'stvakarmaṇi ||",
  );
});

test("Gita 1.1 and 18.66", () => {
  assert.equal(toIast("धर्मक्षेत्रे कुरुक्षेत्रे समवेता युयुत्सवः"), "dharmakṣetre kurukṣetre samavetā yuyutsavaḥ");
  assert.equal(toIast("सर्वधर्मान्परित्यज्य मामेकं शरणं व्रज"), "sarvadharmānparityajya māmekaṃ śaraṇaṃ vraja");
});

test("conjuncts, vowels and signs", () => {
  assert.equal(toIast("ज्ञानं"), "jñānaṃ");
  assert.equal(toIast("कृष्ण"), "kṛṣṇa");
  assert.equal(toIast("ऋषि"), "ṛṣi");
  assert.equal(toIast("पितॄन्"), "pitṝn");
  assert.equal(toIast("ऐश्वर्यं औषधं"), "aiśvaryaṃ auṣadhaṃ");
  assert.equal(toIast("सर्वैः"), "sarvaiḥ");
  assert.equal(toIast("श्रीभगवानुवाच"), "śrībhagavānuvāca");
  assert.equal(toIast("ॐ तत्सत्"), "oṃ tatsat");
  assert.equal(toIast("श्रद्धावाँल्लभते"), "śraddhāvām̐llabhate");
  assert.equal(toIast("१८.६६"), "18.66");
  assert.equal(toIast("दुःखं"), "duḥkhaṃ");
  assert.equal(toIast("छिन्न"), "chinna");
});

test("non-Devanagari passes through and zero-width joiners are dropped", () => {
  assert.equal(toIast("Gita: क\u200dर्म!"), "Gita: karma!");
  assert.equal(toIast(""), "");
});

test("unknownDevanagari finds characters the converter can't map", () => {
  assert.deepEqual(unknownDevanagari("कर्म ॥"), []);
  assert.deepEqual(unknownDevanagari("क\u0951"), ["\u0951"]);
});
