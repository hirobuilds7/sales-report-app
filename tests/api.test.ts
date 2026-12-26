// API の型違い・長さ・AI の失敗（2026-12-24 High-5・Medium-5・Low）。AI は偽物＝外へは1本も出ん
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "../scripts/sample-summarize-body.json";
import { LIMITS } from "@/lib/limits";

const ai = vi.hoisted(() => ({ create: vi.fn(), stream: vi.fn() }));
const made = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    constructor(options: unknown) {
      made(options);
    }
    messages = ai;
  },
}));
const { POST: chat } = await import("@/app/api/chat/route");
const { POST: summarize } = await import("@/app/api/summarize/route");

let ip = 0;
const post = (handler: (r: Request) => Promise<Response>, body: unknown, headers = {}) =>
  handler(
    new Request("http://localhost/api", {
      method: "POST",
      headers: { "cf-connecting-ip": `10.0.0.${++ip}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const says = async function* (...parts: string[]) {
  for (const text of parts) yield { type: "content_block_delta", delta: { type: "text_delta", text } };
};
const fails = async function* () {
  throw new Error('400 {"error":"内部の事情"}');
};

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "dummy-not-a-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  ai.create.mockReset().mockResolvedValue({ content: [{ type: "text", text: "要約です" }] });
  ai.stream.mockReset().mockImplementation(() => says("こん", "にちは"));
});
afterEach(() => vi.unstubAllEnvs());

const context = {
  sourceName: "a.csv",
  rowCount: 3,
  months: [{ month: "2026-07", revenue: 1000 }],
  channels: [{ channel: "Amazon", revenue: 1000, share: 1 }],
  topProducts: [{ productName: "紅茶", category: "食品", revenue: 1000, quantity: 2 }],
};
const ask = (content: unknown, role = "user") => ({ messages: [{ role, content }], context });
const big = "a".repeat(1_000_000);

describe("/api/chat", () => {
  it("正しい形は、そのまま AI へ渡して返事を流す", async () => {
    const res = await post(chat, ask("伸びた商品は？"));
    expect([res.status, await res.text()]).toEqual([200, "こんにちは"]);
    const sent = ai.stream.mock.calls[0][0];
    expect(sent.messages).toEqual([{ role: "user", content: "伸びた商品は？" }]);
    expect(sent.system).toContain("紅茶（食品）: ¥1,000 / 数量2");
  });
  it.each<[string, unknown, number]>([
    ["content が配列（5,000字）", ask([{ type: "text", text: "a".repeat(5000) }]), 400],
    ["content が配列（100万字）", ask([{ type: "text", text: big }]), 413],
    ["content が数・null・空", ask(1), 400],
    ["content が null", ask(null), 400],
    ["content が空", ask("  "), 400],
    ["2,001字", ask("a".repeat(2001)), 400],
    ["role が system", ask("x", "system"), 400],
    ["role 無し", { messages: [{ content: "x" }], context }, 400],
    ["本文が null", "null", 400],
    ["本文が配列", "[]", 400],
    ["壊れた JSON", "{", 400],
    ["messages:[null]", { messages: [null], context }, 400],
    ["messages が空", { messages: [], context }, 400],
    ["21件", { messages: Array(21).fill({ role: "user", content: "x" }), context }, 400],
    ["合計 30,000字ごえ", { messages: Array(5).fill({ role: "assistant", content: "a".repeat(7000) }), context }, 400],
    ["context 無し", { messages: ask("x").messages }, 400],
    ["months が文字", { ...ask("x"), context: { ...context, months: "abc" } }, 400],
    ["月の形が違う", { ...ask("x"), context: { ...context, months: [{ month: "NaN年", revenue: 1 }] } }, 400],
    ["有り得ん月", { ...ask("x"), context: { ...context, months: [{ month: "2026-99", revenue: 1 }] } }, 400],
    ["チャネル31件", { ...ask("x"), context: { ...context, channels: Array(31).fill(context.channels[0]) } }, 400],
    ["使わない欄で 300KB", { ...ask("x"), extra: "a".repeat(300_000) }, 413],
  ])("%s → 断って AI を呼ばん", async (_, body, status) => {
    const res = await post(chat, body);
    expect([res.status, ai.stream.mock.calls.length]).toEqual([status, 0]);
    expect(await res.text()).toMatch(/[ぁ-ん]/);
  });
  it("形を変えても、AI に渡るのは決めた欄だけ", async () => {
    const res = await post(chat, { messages: [{ role: "user", content: "x", cache_control: { type: "ephemeral" } }], context, model: "claude-opus" });
    expect(res.status).toBe(200);
    expect(ai.stream.mock.calls[0][0].messages).toEqual([{ role: "user", content: "x" }]);
  });
  it("字数の上限を全部使っても、本文のバイト数の上限には当たらない", async () => {
    const messages = [
      ...Array.from({ length: 3 }, () => [{ role: "user", content: "あ".repeat(1500) }, { role: "assistant", content: "あ".repeat(7800) }]).flat(),
      { role: "user", content: "あ".repeat(2000) },
    ];
    const name = "あ".repeat(100);
    const full = {
      sourceName: name,
      rowCount: 99_999,
      months: Array.from({ length: LIMITS.MAX_CONTEXT_MONTHS }, () => ({ month: "2026-07", revenue: 123_456_789 })),
      channels: Array(LIMITS.MAX_CONTEXT_CHANNELS).fill({ channel: name, revenue: 123_456_789, share: 0.123456789 }),
      topProducts: Array(10).fill({ productName: name, category: name, revenue: 123_456_789, quantity: 1234 }),
    };
    expect((await post(chat, { messages, context: full })).status).toBe(200);
  });
  it("AI の失敗は 502 と日本語の一言（中身は出さない）", async () => {
    ai.stream.mockImplementation(fails);
    const res = await post(chat, ask("x"));
    expect([res.status, await res.text()]).toEqual([502, "AIから返事をもらえませんでした。少し待ってから、もう一度お送りください。"]);
  });
  it("途中で切れた時は、届いた分に一言を足す", async () => {
    ai.stream.mockImplementation(async function* () {
      yield* says("前半");
      yield* fails();
    });
    expect(await (await post(chat, ask("x"))).text()).toBe("前半\n\n（ここで返事が途切れました。もう一度お送りください。）");
  });
  it("長さの上限で切れた時は、切れた事を書く", async () => {
    ai.stream.mockImplementation(async function* () {
      yield* says("前半");
      yield { type: "message_delta", delta: { stop_reason: "max_tokens" } };
    });
    expect(await (await post(chat, ask("x"))).text()).toBe("前半\n\n（長くなったので、ここで切れています。「続きを教えて」と送ると続きを答えます。）");
  });
  it("相手が途中で切ったら、AI の呼び出しも止める", async () => {
    let signal: AbortSignal | undefined;
    ai.stream.mockImplementation((_, options) => {
      signal = options?.signal;
      return says("前半", ...Array(50).fill("続き"));
    });
    await (await post(chat, ask("x"))).body?.cancel();
    expect(signal?.aborted).toBe(true);
  });
  it("鍵が無い時は、止めている事を伝える", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = await post(chat, ask("x"));
    expect([res.status, await res.text()]).toEqual([503, expect.stringContaining("いまAIの相談を止めています")]);
  });
});

it("有り得ん件数と、10進でない字は断る", async () => {
  const send = (more: object) => post(chat, { messages: [{ role: "user", content: "x" }], context: { ...context, ...more } });
  expect((await send({ months: [{ month: "2026-07", revenue: "1000.5" }] })).status).toBe(200);
  for (const bad of [{ rowCount: -1 }, { rowCount: 1.5 }, { monthCount: -3 }, { months: [{ month: "2026-07", revenue: "0x10" }] }, { months: [{ month: "2026-07", revenue: "1e3" }] }]) expect([bad, (await send(bad)).status]).toEqual([bad, 400]);
});

describe("/api/summarize", () => {
  it("正しい形は AI の要約を返す", async () => {
    const res = await post(summarize, sample);
    expect([res.status, await res.json()]).toEqual([200, { summary: "要約です", source: "ai" }]);
  });
  const product = sample.topProducts[0];
  it.each<[string, unknown, number]>([
    ["quantity が1万字", { ...sample, topProducts: [{ ...product, quantity: "a".repeat(10_000) }] }, 400],
    ["quantity が1万桁の数字", { ...sample, topProducts: [{ ...product, quantity: "9".repeat(10_000) }] }, 400],
    ["quantity が100万字", { ...sample, topProducts: [{ ...product, quantity: big }] }, 413],
    ["quantity が配列", { ...sample, topProducts: [{ ...product, quantity: [1] }] }, 400],
    ["商品名が 2,001字", { ...sample, topProducts: [{ ...product, productName: "あ".repeat(2001) }] }, 400],
    ["商品名が文字でない", { ...sample, topProducts: [{ ...product, productName: { a: 1 } }] }, 400],
    ["channels が文字", { ...sample, channels: "abc" }, 400],
    ["channels:[null]", { ...sample, channels: [null] }, 400],
    ["topProducts が配列でない", { ...sample, topProducts: { a: 1 } }, 400],
    ["total 欠け", { ...sample, total: undefined }, 400],
    ["total が文字", { ...sample, total: "たくさん" }, 400],
    ["total が大きすぎる", { ...sample, total: 1e300 }, 400],
    ["hasPrevious が文字", { ...sample, prevMonth: { ...sample.prevMonth, hasPrevious: "false" } }, 400],
    ["prevMonth が空", { ...sample, prevMonth: {} }, 400],
    ["有り得ん月", { ...sample, month: "2026-00" }, 400],
    ["month の形が違う", { ...sample, month: "2026年7月" }, 400],
    ["本文が null", "null", 400],
  ])("%s → 断って AI を呼ばん", async (_, body, status) => {
    const res = await post(summarize, body);
    expect([res.status, ai.create.mock.calls.length]).toEqual([status, 0]);
    expect((await res.json()).error).toMatch(/[ぁ-ん]/);
  });
  it("要約が長さの上限で切れた時は、切れた事を書く", async () => {
    ai.create.mockResolvedValue({ content: [{ type: "text", text: "途中まで" }], stop_reason: "max_tokens" });
    expect((await (await post(summarize, sample)).json()).summary).toBe("途中まで（長くなったので、ここで切れています）");
  });
  it("シェアの無いチャネル（売上がマイナス）も通る", async () => {
    await post(summarize, { ...sample, channels: [{ channel: "楽天", revenue: -500, share: null }] });
    expect(ai.create.mock.calls[0][0].messages[0].content).toContain("- 楽天: ¥-500（シェア—）");
  });
  it("数字の文字列は数に直し、知らない欄は渡さない", async () => {
    await post(summarize, { ...sample, topProducts: [{ ...product, quantity: "460", memo: "渡さない字" }] });
    const prompt = ai.create.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain("/ 数量460");
    expect(prompt).not.toMatch(/NaN|undefined|渡さない字/);
  });
  it("比べる月の率が無い時（null）も通る", async () => {
    await post(summarize, { ...sample, prevYear: { previous: 0, deltaRate: null } });
    expect(ai.create.mock.calls[0][0].messages[0].content).toContain("前年同月比: —（前年同月: ¥0）");
  });
  it("比べる月のデータが無い時は、0円ではなくデータなしと書く", async () => {
    const none = { previous: 0, hasPrevious: false, deltaRate: null };
    await post(summarize, { ...sample, prevMonth: none, prevYear: none });
    const prompt = ai.create.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain("前月比: 前月のデータなし\n前年同月比: 前年同月のデータなし");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await (await post(summarize, { ...sample, prevYear: none })).json()).summary).toContain("（前月比+10.9%・前年同月のデータなし）");
  });
  it.each(["失敗", "空の返事"])("AI の%sは定型文に替え、鍵の話も中身も出さない", async (how) => {
    if (how === "失敗") ai.create.mockRejectedValue(new Error("内部の事情"));
    else ai.create.mockResolvedValue({ content: [] });
    const text = await (await post(summarize, sample)).text();
    expect(JSON.parse(text)).toMatchObject({ source: "template", reason: "failed" });
    expect(text).not.toMatch(/内部の事情|API_KEY/);
  });
  it("鍵が無い時は、失敗とは別の印で返す", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await (await post(summarize, sample)).json()).toMatchObject({ source: "template", reason: "off" });
    expect(ai.create).not.toHaveBeenCalled();
  });
  it("断った物は回数に数えない", async () => {
    const same = { "cf-connecting-ip": "10.9.9.9" };
    for (let i = 0; i < 15; i++) await post(summarize, "null", same);
    expect((await post(summarize, sample, same)).status).toBe(200);
  });
});

it("AI の自動のやり直しは切る＝回数制限の1回分で、呼ぶのも1回だけ", () => {
  expect(made.mock.calls.length).toBeGreaterThan(0);
  for (const [options] of made.mock.calls) expect(options).toMatchObject({ maxRetries: 0 });
});

describe("AI が黙ったままの時", () => {
  /** 合図で止められるまで、何も返さない偽物（本物の SDK と同じく、止めると投げる） */
  const silent = (signal?: AbortSignal) => new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
  afterEach(() => vi.useRealTimers());
  it("相談は30秒で呼び出しを止め、日本語の一言を返す", async () => {
    vi.useFakeTimers();
    ai.stream.mockImplementation(async function* (_: unknown, options: { signal: AbortSignal }) {
      await silent(options.signal);
    });
    const res = post(chat, ask("x"));
    await vi.advanceTimersByTimeAsync(LIMITS.AI_WAIT_MS + 1);
    expect([(await res).status, await (await res).text()]).toEqual([502, expect.stringContaining("返事をもらえませんでした")]);
  });
  it("途中で黙った時は、届いた分に一言を足す", async () => {
    vi.useFakeTimers();
    ai.stream.mockImplementation(async function* (_: unknown, options: { signal: AbortSignal }) {
      yield* says("前半");
      await silent(options.signal);
    });
    const text = post(chat, ask("x")).then((r) => r.text());
    await vi.advanceTimersByTimeAsync(LIMITS.AI_WAIT_MS + 1);
    expect(await text).toBe("前半\n\n（ここで返事が途切れました。もう一度お送りください。）");
  });
  it("字が届き続ける間は、30秒を越えても止めない", async () => {
    vi.useFakeTimers();
    ai.stream.mockImplementation(async function* () {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 20_000));
        yield* says("続き");
      }
    });
    const text = post(chat, ask("x")).then((r) => r.text());
    await vi.advanceTimersByTimeAsync(90_000);
    expect(await text).toBe("続き続き続き続き");
  });
  it("要約は定型文に替える", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    ai.create.mockImplementation((_: unknown, options: { signal: AbortSignal }) => silent(options.signal));
    const res = post(summarize, sample);
    await vi.waitFor(() => expect(ai.create).toHaveBeenCalled());
    limit.abort();
    expect(await (await res).json()).toMatchObject({ source: "template", reason: "failed", summary: expect.stringMatching(/^\d+年\d+月の売上は/) });
    expect(timeout).toHaveBeenCalledWith(LIMITS.AI_WAIT_MS);
    timeout.mockRestore();
  });
  it("断られた時は、断りの一言を足す", async () => {
    ai.stream.mockImplementation(async function* () {
      yield { type: "message_delta", delta: { stop_reason: "refusal" } };
    });
    expect(await (await post(chat, ask("x"))).text()).toContain("この質問には、これ以上答えられません");
  });
});

it("要約も、相手が途中で切ったら AI の呼び出しを止める", async () => {
  const gone = new AbortController();
  let signal: AbortSignal | undefined;
  ai.create.mockImplementation((_: unknown, options: { signal: AbortSignal }) => {
    signal = options.signal;
    return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
  });
  const res = summarize(new Request("http://localhost/api", { method: "POST", headers: { "cf-connecting-ip": "10.1.0.1" }, body: JSON.stringify(sample), signal: gone.signal }));
  await vi.waitFor(() => expect(ai.create).toHaveBeenCalled());
  gone.abort();
  await res;
  expect(signal?.aborted).toBe(true);
});
