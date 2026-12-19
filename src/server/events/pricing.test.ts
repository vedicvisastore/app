/**
 * Event quote engine tests. Run: npm run test:events
 * The numbers here are MADE-UP test values (not the owner's prices, which live only in the database).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { computeQuote, EMPTY_RULES, rulesFrom, tripDaysBetween, type PricingRules, type QuoteInputs } from "./pricing";

const R: PricingRules = {
  baseFee: { d1: 10_000, d2: 19_000, d3: 27_000, d4: 35_000 },
  extensionPerDay: null,
  teamMemberPerDay: 2_500,
  standardMinutes: 180,
  extraIncrementMinutes: 30,
  extraIncrementRate: 1_500,
  modeBPerPerson: 4_000,
  modeBBasis: "trip",
  foodPerDay: 700,
  instrumentReference: { local: 1_100, nearby: 1_200, further: 1_300 },
  taxPercent: null,
};

/** One-day solo programme, 2 hours, client arranges stay and sound, mode A with no travel rows. */
const base = (over: Partial<QuoteInputs> = {}): QuoteInputs => ({
  departureDate: "2027-02-10",
  returnDate: "2027-02-10",
  teamSize: 1,
  performanceDays: 1,
  performanceMinutes: 120,
  travelMode: "A",
  travelCosts: [],
  accommodation: { mode: "client" },
  sound: { mode: "client" },
  ...over,
});
const line = (q: ReturnType<typeof computeQuote>, key: string) => q.lines.find((l) => l.key === key);
const days = (n: number) => ({ departureDate: "2027-02-10", returnDate: `2027-02-${String(9 + n).padStart(2, "0")}` });

describe("trip days", () => {
  test("inclusive calendar days, travel-only days count", () => {
    assert.equal(tripDaysBetween("2027-02-10", "2027-02-10"), 1);
    assert.equal(tripDaysBetween("2027-02-10", "2027-02-12"), 3);
    assert.equal(tripDaysBetween("2027-02-28", "2027-03-01"), 2);
    assert.equal(tripDaysBetween("2027-02-12", "2027-02-10"), null);
    assert.equal(tripDaysBetween("", "2027-02-10"), null);
  });
});

describe("base fee", () => {
  for (const [n, fee] of [[1, 10_000], [2, 19_000], [3, 27_000], [4, 35_000]] as const) {
    test(`${n}-day solo uses the ${n}-day fee, nothing else`, () => {
      const q = computeQuote(R, base({ ...days(n), performanceDays: 1 }));
      assert.equal(line(q, "base")?.amount, fee);
      assert.equal(line(q, "team"), undefined, "no team line for a solo artist");
      assert.equal(q.tripDays, n);
      // Food for the one traveller each trip day (mode A).
      assert.equal(line(q, "food")?.amount, 700 * n);
      assert.equal(q.internalTotal, fee + 700 * n);
      assert.equal(q.complete, true);
    });
  }

  test("travel-only days count as trip days (1 show, 3 days away = 3-day fee)", () => {
    const q = computeQuote(R, base({ departureDate: "2027-02-10", returnDate: "2027-02-12", performanceDays: 1 }));
    assert.equal(q.tripDays, 3);
    assert.equal(line(q, "base")?.amount, 27_000);
  });

  test("over 4 days without a rule or custom amount needs admin, never extrapolated", () => {
    const q = computeQuote(R, base(days(6)));
    const b = line(q, "base")!;
    assert.equal(b.amount, null);
    assert.equal(b.status, "needs_admin");
    assert.equal(q.complete, false);
    assert.ok(q.issues.some((i) => i.includes("over 4 days")));
  });

  test("over 4 days with a custom amount", () => {
    const q = computeQuote(R, base({ ...days(6), customBaseFee: 50_000 }));
    assert.equal(line(q, "base")?.amount, 50_000);
    assert.equal(line(q, "base")?.status, "ok");
  });

  test("over 4 days with an approved extension rule", () => {
    const q = computeQuote({ ...R, extensionPerDay: 6_000 }, base(days(6)));
    assert.equal(line(q, "base")?.amount, 35_000 + 2 * 6_000);
  });

  test("unset fee is needs admin with no amount", () => {
    const q = computeQuote(EMPTY_RULES, base());
    assert.equal(line(q, "base")?.amount, null);
    assert.equal(line(q, "base")?.status, "needs_admin");
    assert.equal(line(q, "food")?.status, "needs_admin");
    assert.equal(q.internalTotal, 0);
    assert.equal(q.complete, false);
  });

  test("bad dates make the quote incomplete", () => {
    const q = computeQuote(R, base({ departureDate: "2027-02-12", returnDate: "2027-02-10" }));
    assert.equal(q.complete, false);
    assert.equal(line(q, "base"), undefined);
  });
});

describe("team", () => {
  test("(team − 1) × per-member × trip days; lead counted in the team", () => {
    const q = computeQuote(R, base({ ...days(2), teamSize: 4 }));
    assert.equal(line(q, "team")?.amount, 3 * 2_500 * 2);
    assert.equal(line(q, "food")?.amount, 4 * 2 * 700);
    assert.equal(q.internalTotal, 19_000 + 15_000 + 5_600);
  });

  test("fewer travelling members than the team (food only for travellers)", () => {
    const q = computeQuote(R, base({ ...days(2), teamSize: 4, travellingMembers: 3 }));
    assert.equal(line(q, "food")?.amount, 3 * 2 * 700);
  });

  test("local musicians are separate lines, not extra team members", () => {
    const q = computeQuote(R, base({ teamSize: 2, localMusicians: [{ label: "Dholak player", amount: 3_000 }] }));
    assert.equal(line(q, "team")?.amount, 2_500);
    assert.equal(line(q, "musician:0")?.amount, 3_000);
  });
});

describe("performance time", () => {
  test("3 h or less: no extra time", () => {
    for (const m of [60, 179, 180]) assert.equal(line(computeQuote(R, base({ performanceMinutes: m })), "extraTime"), undefined);
  });

  test("over 3 h: billed in 30-minute blocks, needs approval until approved", () => {
    const q = computeQuote(R, base({ performanceMinutes: 200 }));
    const x = line(q, "extraTime")!;
    assert.equal(x.amount, 1 * 1_500); // 20 min over → 1 block
    assert.equal(x.status, "needs_approval");
    assert.equal(q.complete, false);
    const ok = computeQuote(R, base({ performanceMinutes: 240, extraTimeApproved: true }));
    assert.equal(line(ok, "extraTime")?.amount, 2 * 1_500);
    assert.equal(ok.complete, true);
  });

  test("extra time is per performance day", () => {
    const q = computeQuote(R, base({ ...days(2), performanceDays: 2, performanceMinutes: 240, extraTimeApproved: true }));
    assert.equal(line(q, "extraTime")?.amount, 2 * 2 * 1_500);
  });

  test("no extra-time rate set: needs admin (no default rate)", () => {
    const q = computeQuote({ ...R, extraIncrementRate: null }, base({ performanceMinutes: 240, extraTimeApproved: true }));
    assert.equal(line(q, "extraTime")?.amount, null);
    assert.equal(line(q, "extraTime")?.status, "needs_admin");
    assert.equal(q.complete, false, "a quote over 3 h without a rate can't be finished automatically");
  });

  test("owner 2026-12-19: the extra-time rate ships unset", () => {
    assert.equal(EMPTY_RULES.extraIncrementRate, null);
    const q = computeQuote(EMPTY_RULES, base({ performanceMinutes: 181, extraTimeApproved: true }));
    assert.equal(line(q, "extraTime")?.status, "needs_admin");
    assert.equal(q.complete, false);
  });

  test("Jagran (night-long) is extended time, priced only by the extra-time rule", () => {
    const q = computeQuote(R, base({ performanceMinutes: 8 * 60, extraTimeApproved: true }));
    assert.equal(line(q, "extraTime")?.amount, 10 * 1_500); // 5 h over → 10 blocks
    assert.equal(line(q, "base")?.amount, 10_000, "no hidden Jagran multiplier");
  });

  test("custom increment length", () => {
    const q = computeQuote({ ...R, extraIncrementMinutes: 60 }, base({ performanceMinutes: 200, extraTimeApproved: true }));
    assert.equal(line(q, "extraTime")?.amount, 1_500);
  });

  test("more performance days than trip days is flagged", () => {
    const q = computeQuote(R, base({ performanceDays: 2 }));
    assert.equal(q.complete, false);
    assert.ok(q.issues.some((i) => i.startsWith("Performance days")));
  });
});

describe("travel modes", () => {
  test("mode A: itemised rows + food", () => {
    const q = computeQuote(R, base({ ...days(2), teamSize: 2, travelCosts: [{ kind: "rail", label: "Train tickets", amount: 8_000 }, { kind: "local", label: "Taxi", amount: 1_200 }] }));
    assert.equal(line(q, "travel:0")?.amount, 8_000);
    assert.equal(line(q, "travel:1")?.amount, 1_200);
    assert.equal(line(q, "food")?.amount, 2 * 2 * 700);
    assert.equal(line(q, "travelFixed"), undefined);
  });

  test("mode A: a row without an amount needs admin", () => {
    const q = computeQuote(R, base({ travelCosts: [{ kind: "air", label: "Flights", amount: null }] }));
    assert.equal(line(q, "travel:0")?.status, "needs_admin");
    assert.equal(q.complete, false);
  });

  test("mode B: fixed per person per trip, no food line, itemised rows ignored (never stacked)", () => {
    const q = computeQuote(R, base({ ...days(3), teamSize: 3, travelMode: "B", travelCosts: [{ kind: "rail", label: "Train", amount: 9_999 }] }));
    assert.equal(line(q, "travelFixed")?.amount, 3 * 4_000);
    assert.equal(line(q, "food"), undefined);
    assert.equal(line(q, "travel:0"), undefined);
    assert.ok(q.issues.some((i) => i.includes("ignored")));
    assert.equal(q.internalTotal, 27_000 + 2 * 2_500 * 3 + 12_000);
  });

  test("mode B is per person for the whole trip, not per day (owner 2026-12-19)", () => {
    const one = computeQuote(R, base({ ...days(1), teamSize: 2, travelMode: "B" }));
    const three = computeQuote(R, base({ ...days(3), teamSize: 2, travelMode: "B" }));
    assert.equal(line(one, "travelFixed")?.amount, 2 * 4_000);
    assert.equal(line(three, "travelFixed")?.amount, 2 * 4_000);
  });

  test("mode B unset: needs admin", () => {
    const q = computeQuote({ ...R, modeBPerPerson: null }, base({ travelMode: "B" }));
    assert.equal(line(q, "travelFixed")?.status, "needs_admin");
  });
});

describe("accommodation and sound", () => {
  test("client arranged: zero, marked as the client's", () => {
    const q = computeQuote(R, base());
    assert.deepEqual([line(q, "stay")?.amount, line(q, "stay")?.status], [0, "client"]);
    assert.deepEqual([line(q, "sound")?.amount, line(q, "sound")?.status], [0, "client"]);
  });

  test("admin arranged with an estimate / quote", () => {
    const q = computeQuote(R, base({ accommodation: { mode: "admin", estimate: 6_000 }, sound: { mode: "admin", quote: 9_000 } }));
    assert.equal(line(q, "stay")?.amount, 6_000);
    assert.equal(line(q, "sound")?.amount, 9_000);
    assert.equal(q.complete, true);
  });

  test("admin arranged without an amount: needs admin, never assumed free", () => {
    const q = computeQuote(R, base({ accommodation: { mode: "admin" }, sound: { mode: "admin" } }));
    assert.equal(line(q, "stay")?.status, "needs_admin");
    assert.equal(line(q, "sound")?.status, "needs_admin");
    assert.equal(line(q, "stay")?.amount, null);
  });

  test("pending: no amount, quote not complete", () => {
    const q = computeQuote(R, base({ accommodation: { mode: "pending" }, sound: { mode: "pending" } }));
    assert.equal(line(q, "stay")?.status, "pending");
    assert.equal(line(q, "sound")?.status, "pending");
    assert.equal(q.complete, false);
  });

  test("sound not required: no line", () => {
    assert.equal(line(computeQuote(R, base({ sound: { mode: "not_required" } })), "sound"), undefined);
  });
});

describe("instruments and other costs", () => {
  test("hired instruments use the admin's quote; reference is only a hint", () => {
    const q = computeQuote(R, base({ instruments: [{ label: "Harmonium", tier: "local", quote: 1_800, supplier: "Music shop", approved: true }, { label: "Mridanga", tier: "further" }] }));
    assert.equal(line(q, "instrument:0")?.amount, 1_800);
    assert.equal(line(q, "instrument:1")?.amount, null);
    assert.equal(line(q, "instrument:1")?.status, "needs_admin");
    assert.match(line(q, "instrument:1")!.note!, /reference/);
  });

  test("unapproved hire needs approval", () => {
    const q = computeQuote(R, base({ instruments: [{ label: "Dhol", tier: "nearby", quote: 1_000 }] }));
    assert.equal(line(q, "instrument:0")?.status, "needs_approval");
  });

  test("at most 5 instruments", () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ label: `I${i}`, tier: "local" as const, quote: 100, approved: true }));
    const q = computeQuote(R, base({ instruments: six }));
    assert.equal(q.lines.filter((l) => l.key.startsWith("instrument:")).length, 5);
    assert.ok(q.issues.some((i) => i.includes("At most 5")));
  });

  test("other costs need approval", () => {
    const q = computeQuote(R, base({ otherCosts: [{ label: "Parking", amount: 500, approved: true }, { label: "Flowers", amount: 800 }] }));
    assert.equal(line(q, "other:0")?.status, "ok");
    assert.equal(line(q, "other:1")?.status, "needs_approval");
  });
});

describe("overrides and tax", () => {
  test("override replaces the amount and keeps the original + reason", () => {
    const q = computeQuote(R, base({ overrides: { base: { amount: 9_000, reason: "Temple seva discount" } } }));
    const b = line(q, "base")!;
    assert.equal(b.amount, 9_000);
    assert.deepEqual(b.override, { from: 10_000, reason: "Temple seva discount" });
  });

  test("override can fill a needs-admin line", () => {
    const q = computeQuote({ ...R, extraIncrementRate: null }, base({ performanceMinutes: 240, overrides: { extraTime: { amount: 2_000, reason: "Agreed on call" } } }));
    assert.equal(line(q, "extraTime")?.amount, 2_000);
    assert.equal(line(q, "extraTime")?.status, "ok");
  });

  test("override without a reason is not used", () => {
    const q = computeQuote(R, base({ overrides: { base: { amount: 1, reason: " " } } }));
    assert.equal(line(q, "base")?.amount, 10_000);
    assert.ok(q.issues.some((i) => i.includes("reason")));
  });

  test("no tax line until configured; then a percent of the lines", () => {
    assert.equal(line(computeQuote(R, base()), "tax"), undefined);
    const q = computeQuote({ ...R, taxPercent: 18 }, base());
    assert.equal(line(q, "tax")?.amount, Math.round(((10_000 + 700) * 18) / 100));
  });
});

describe("rules storage and snapshots", () => {
  test("rulesFrom keeps only well-formed values", () => {
    const r = rulesFrom({ baseFee: { d1: 100, d2: "x", d3: -5, d4: 1.5 }, foodPerDay: 50, modeBBasis: "day", taxPercent: 900, standardMinutes: 0 });
    assert.deepEqual(r.baseFee, { d1: 100, d2: null, d3: null, d4: null });
    assert.equal(r.foodPerDay, 50);
    assert.equal(r.modeBBasis, "trip", "a stored per-day basis is ignored: mode B is per trip");
    assert.equal(r.taxPercent, null);
    assert.equal(r.standardMinutes, 180);
    assert.deepEqual(rulesFrom({}), EMPTY_RULES);
  });

  test("a revised quote after a rule change uses the new rules; the old snapshot is unchanged", () => {
    const input = base({ ...days(2), teamSize: 2 });
    // Saving a quote stores a JSON copy of the rules and the result (src/server/events/quotes.ts).
    const snapshot = JSON.parse(JSON.stringify({ rules: R, inputs: input, result: computeQuote(R, input) }));
    const frozen = JSON.stringify(snapshot);

    const newRules: PricingRules = { ...R, baseFee: { ...R.baseFee, d2: 21_000 }, foodPerDay: 800 };
    const revised = computeQuote(newRules, input);
    assert.equal(line(revised, "base")?.amount, 21_000);
    assert.notEqual(revised.internalTotal, snapshot.result.internalTotal);

    assert.equal(JSON.stringify(snapshot), frozen, "old snapshot untouched");
    assert.deepEqual(computeQuote(snapshot.rules, snapshot.inputs), snapshot.result, "old snapshot still reproduces itself");
  });
});
