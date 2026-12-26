// 回数制限＝並べて呼んでも上限を越えない。本番と同じ workerd では scripts/rate-limit-parallel.mjs で確かめる
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "@/lib/limits";
import { checkRateLimit, ipBucket } from "@/lib/rate-limit";
import { takeSeats, type Seat } from "@/lib/seats";

const CONTEXT = Symbol.for("__cloudflare-context__");
const g = globalThis as unknown as Record<symbol, unknown>;
const req = (ip: string) => new Request("http://localhost/api/summarize", { headers: { "cf-connecting-ip": ip } });
const volley = async (ips: string[]) => {
  const v = await Promise.all(ips.map((ip) => checkRateLimit(req(ip))));
  return { passed: v.filter((x) => x.ok).length, stoppedBy: [...new Set(v.map((x) => (x.ok ? "" : x.rule.name)).filter(Boolean))] };
};

let day = 0;
beforeEach(() => {
  // 試験ごとに別の日にして、前の試験の数を引きずらない
  vi.useFakeTimers({ now: Date.parse("2026-12-24T03:00:00Z") + day++ * 86_400_000 });
});
afterEach(() => {
  delete g[CONTEXT];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const onWorkers = () => vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });

/** 返事が遅れて届く Durable Object の偽物（中の席取りは本物の takeSeats） */
function fakeNamespace() {
  onWorkers();
  const counts = new Map<string, number>();
  const calls = { n: 0 };
  const take = async (seats: Seat[]) => {
    calls.n++;
    await Promise.resolve();
    const full = takeSeats({ get: (k) => counts.get(k) ?? 0, set: (k, n) => void counts.set(k, n) }, seats);
    await Promise.resolve();
    return full;
  };
  g[CONTEXT] = { env: { RATE_LIMITER: { idFromName: (n: string) => n, get: () => ({ take }) } } };
  return calls;
}

for (const [where, setup] of [["Node（メモリ）", () => {}], ["Workers（Durable Object）", fakeNamespace]] as const) {
  describe(`回数制限・${where}`, () => {
    it.each([20, 60, 150])("同じ IP から %i 本を同時に → 1分10件だけ", async (n) => {
      setup();
      expect(await volley(Array(n).fill("198.51.100.1"))).toEqual({ passed: LIMITS.IP_PER_MINUTE, stoppedBy: ["ip-minute"] });
    });
    it("1分ごとに 60 本ずつ撃っても、1日50件まで", async () => {
      setup();
      let passed = 0;
      for (let m = 0; m < 7; m++) {
        passed += (await volley(Array(60).fill("198.51.100.1"))).passed;
        vi.advanceTimersByTime(60_000);
      }
      expect(passed).toBe(LIMITS.IP_PER_DAY);
    });
    it("IP を散らして 400 本を同時に → 全体で300件まで", async () => {
      setup();
      expect(await volley(Array.from({ length: 400 }, (_, i) => `203.0.113.${i % 80}`))).toEqual({ passed: LIMITS.GLOBAL_PER_DAY, stoppedBy: ["global-day"] });
    });
    it("止まった要求は席を取らない（次の1分にまた10件通る）", async () => {
      setup();
      await volley(Array(100).fill("198.51.100.1"));
      vi.advanceTimersByTime(60_000);
      expect((await volley(Array(10).fill("198.51.100.1"))).passed).toBe(10);
    });
  });
}

describe("Durable Object が使えない時", () => {
  it("落ちている・設定が無い時は通さない（利用料を守る側に倒す）", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    onWorkers();
    g[CONTEXT] = { env: { RATE_LIMITER: { idFromName: () => 0, get: () => ({ take: async () => Promise.reject(new Error("overloaded")) }) } } };
    expect(await volley(["198.51.100.1"])).toEqual({ passed: 0, stoppedBy: ["unavailable"] });
    g[CONTEXT] = { env: {} };
    expect(await volley(["198.51.100.1"])).toEqual({ passed: 0, stoppedBy: ["unavailable"] });
  });
  it("手元の Node に入る偽の Workers の環境（Durable Object は動かない）では、メモリで数える", async () => {
    g[CONTEXT] = { env: { RATE_LIMITER: { idFromName: () => 0, get: () => ({ take: async () => Promise.reject(new Error("local")) }) } } };
    expect((await volley(Array(20).fill("198.51.100.1"))).passed).toBe(10);
  });
  it("止めた相手が撃ち続けても、Durable Object は呼ばない", async () => {
    const calls = fakeNamespace();
    await volley(Array(20).fill("198.51.100.1"));
    calls.n = 0;
    await volley(Array(50).fill("198.51.100.1"));
    expect(calls.n).toBe(0);
  });
});

describe("IPv6 は /64 でまとめて数える", () => {
  it.each([
    ["203.0.113.5", "203.0.113.5"],
    ["unknown", "unknown"],
    ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2::/64"],
    ["2001:db8:1:2::1", "2001:db8:1:2::/64"],
    ["2001:0DB8:0001:0002::1", "2001:db8:1:2::/64"],
    ["2001:0db8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
  ])("%s → %s", (ip, bucket) => expect(ipBucket(ip)).toBe(bucket));
  it("同じ回線の中でアドレスを替えて 60 本を同時に → 1分10件だけ", async () => {
    const ips = Array.from({ length: 60 }, (_, i) => `2001:db8:1:2::${(i + 1).toString(16)}`);
    expect(await volley(ips)).toEqual({ passed: LIMITS.IP_PER_MINUTE, stoppedBy: ["ip-minute"] });
  });
  it("別の /64 は別に数える", async () => {
    expect((await volley([...Array(20).fill("2001:db8:1:2::1"), ...Array(20).fill("2001:db8:1:3::1")])).passed).toBe(20);
  });
});
