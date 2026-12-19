import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/words/route";
import { POST as seedsPost } from "@/app/api/seeds/route";
import { insertReadKey, rawGet, resetDb, READ_KEY } from "../helpers/db";
import { DDG_NO_RESULTS_HTML, mockFetch } from "../helpers/fetch";

/**
 * Regression tests for the per-address floors added with the 2026-12-20
 * data-protection review. vitest runs without VERCEL/TRUST_PROXY, so every
 * request here shares the "local" address — exactly the condition the floors
 * exist for. setup.ts lifts the floors out of the way for every other file;
 * this file sets them low and restores the setup values on exit.
 */

const SETUP_VALUES = {
  READ_IP_PER_MIN: process.env.READ_IP_PER_MIN,
  SUBMIT_IP_PER_HOUR: process.env.SUBMIT_IP_PER_HOUR,
  SEEDS_IP_PER_HOUR: process.env.SEEDS_IP_PER_HOUR,
};
afterAll(() => {
  for (const [key, value] of Object.entries(SETUP_VALUES)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function postWord(word: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/words", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ word, definition: `A ${word} is coined by the address-floor regression test.` }),
  });
}

function getKey(query = ""): Request {
  // The read gate needs a real issued key; the suite's dedicated read key rides along.
  return new Request(`http://localhost/api/words${query}`, {
    headers: { "x-contribution-key": READ_KEY },
  });
}

function postSeed(url: string): Request {
  return new Request("http://localhost/api/seeds", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

beforeEach(async () => {
  vi.unstubAllGlobals();
  await resetDb();
  await insertReadKey();
  mockFetch({ search: { html: DDG_NO_RESULTS_HTML }, dictionary: { status: 404 } });
  // Low floors, re-asserted per test so an env leak from another file in this
  // worker cannot silence the regression.
  process.env.SUBMIT_IP_PER_HOUR = "2";
  process.env.READ_IP_PER_MIN = "3";
  process.env.SEEDS_IP_PER_HOUR = "2";
});

describe("per-address floors under the free-key model", () => {
  it("a keyless caller cannot mint a fresh submit bucket per request (finding 1)", async () => {
    const first = await POST(postWord("floornest"));
    const second = await POST(postWord("floornesttoo"));
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);

    const keysAfterTwo = (await rawGet<{ n: number }>("SELECT COUNT(*) AS n FROM keys"))?.n ?? 0;
    // The third submission must be refused BEFORE another key is minted —
    // that is the whole point: minting must not reset the budget. (The keys
    // table also holds the suite's read key, so count by growth, not by 2.)
    const third = await POST(postWord("nestfloop"));
    expect(third.status).toBe(429);
    const keysAfterThree = (await rawGet<{ n: number }>("SELECT COUNT(*) AS n FROM keys"))?.n ?? 0;
    expect(keysAfterThree).toBe(keysAfterTwo);
  });

  it("reads are capped per address, not only per key (finding 2)", async () => {
    await insertReadKey();
    let last = 0;
    for (let i = 0; i < 4; i++) {
      last = (await GET(getKey("?limit=1"))).status;
    }
    // Three reads pass (READ_IP_PER_MIN = 3); the fourth hits the address floor.
    expect(last).toBe(429);
  });

  it("seeds cannot be farmed by minting keys either", async () => {
    const first = await seedsPost(postSeed("https://example.com/floor-a"));
    const second = await seedsPost(postSeed("https://example.com/floor-b"));
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);
    const third = await seedsPost(postSeed("https://example.com/floor-c"));
    expect(third.status).toBe(429);
  });

  it("the floors count per address even when every request carries a different key", async () => {
    process.env.SUBMIT_IP_PER_HOUR = "2";
    // Each request supplies a DIFFERENT self-invented key — the route registers
    // supplied keys, which used to mean a fresh per-key bucket every time.
    const first = await POST(postWord("floorkeyone", { "x-contribution-key": "ck_floor_aaaaaaaaaaaaaaaaaaaaa1" }));
    const second = await POST(postWord("floorkeytwo", { "x-contribution-key": "ck_floor_bbbbbbbbbbbbbbbbbbbbb2" }));
    expect(first.status).not.toBe(429);
    expect(second.status).not.toBe(429);
    const third = await POST(postWord("floorkeythree", { "x-contribution-key": "ck_floor_cccccccccccccccccccccc3" }));
    expect(third.status).toBe(429);
  });
});
