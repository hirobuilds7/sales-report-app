// 月の切替（High-4）・チャットの続け方（Medium-1）・保存するファイル（Low）
import { describe, expect, it } from "vitest";
import { aggregateByChannel, compareTotals, dailyTrend, formatAxisYen, formatYen, monthlyTrend } from "@/lib/aggregate";
import { historyToSend, type ChatEntry } from "@/lib/chat-history";
import { LIMITS } from "@/lib/limits";
import { makeDataset } from "@/lib/dataset";
import { noticeLines } from "@/lib/notices";
import { parseSalesCsv } from "@/lib/parse-csv";
import { buildMonthlyReportText } from "@/lib/report-text";
import { requestSummary, type SummaryState } from "@/lib/summary";
import type { SalesRow } from "@/lib/types";

const sale = (date: string, revenue: number, more: Partial<SalesRow> = {}): SalesRow => ({
  date, channel: "Amazon", sku: "A", productName: "紅茶", category: "食品", quantity: 1, unitPrice: revenue, revenue, ...more,
});
const rows = [sale("2026-06-01", 1000), sale("2026-07-01", 2000)];

describe("AI要約と月の切替", () => {
  /** 画面と同じ持ち方。返事は好きな順で返せる */
  function screen() {
    const all: Record<string, SummaryState> = {};
    const waiting: Record<string, (r: Response) => void> = {};
    const start = (month: string) =>
      requestSummary(rows, month, (m, change) => void (all[m] = { ...all[m], ...change }), (_url, init) =>
        new Promise((resolve) => void (waiting[JSON.parse(String(init?.body)).month] = resolve)));
    const reply = (month: string, summary = `${month} の要約`) => waiting[month](Response.json({ summary, source: "ai" }));
    return { all, start, reply };
  }
  it("6月を頼んで待つ間に7月へ替えても、7月には出ず、保存するファイルにも入らない", async () => {
    const s = screen();
    const june = s.start("2026-06");
    expect(s.all["2026-06"].loading).toBe(true);
    s.reply("2026-06");
    await june;
    expect(s.all["2026-07"]).toBeUndefined();
    expect(buildMonthlyReportText(rows, "2026-07", { summary: s.all["2026-07"] })).not.toContain("要約");
    expect(buildMonthlyReportText(rows, "2026-06", { summary: s.all["2026-06"] })).toContain("■ AI要約\n2026-06 の要約");
  });
  it("2つの月を続けて頼み、返事の順が逆になっても入れ替わらない", async () => {
    const s = screen();
    const both = [s.start("2026-06"), s.start("2026-07")];
    s.reply("2026-07");
    s.reply("2026-06");
    await Promise.all(both);
    expect([s.all["2026-06"].text, s.all["2026-07"].text]).toEqual(["2026-06 の要約", "2026-07 の要約"]);
  });
  it("回数制限の一言はそのまま、通信の失敗は日本語で出す", async () => {
    const run = async (send: typeof fetch) => {
      let state: SummaryState = {};
      await requestSummary(rows, "2026-07", (_, c) => void (state = { ...state, ...c }), send);
      return state;
    };
    expect(await run(async () => Response.json({ error: "1分ほど待ってください" }, { status: 429 }))).toEqual({ loading: false, error: "1分ほど待ってください" });
    for (const send of [async () => new Response("<html>", { status: 502 }), async () => Promise.reject(new TypeError("Failed to fetch"))]) {
      expect((await run(send)).error).toBe("AI要約を作れませんでした。通信を確かめて、もう一度押してください。");
    }
  });
  it("AI の失敗と鍵なしで、違う訳を出す", async () => {
    const note = async (reason: string) => {
      let state: SummaryState = {};
      await requestSummary(rows, "2026-07", (_, c) => void (state = { ...state, ...c }), async () => Response.json({ summary: "定型文", source: "template", reason }));
      return state.note;
    };
    expect(await note("failed")).toContain("作れませんでした");
    expect(await note("off")).toContain("止めています");
  });
});

describe("保存するファイル", () => {
  it("発行日は日本の日付", () => {
    expect(buildMonthlyReportText(rows, "2026-07", { now: new Date("2026-07-31T22:30:00Z") })).toContain("発行日：2026-08-01");
    expect(buildMonthlyReportText(rows, "2026-07", { now: new Date("2026-07-31T14:59:59Z") })).toContain("発行日：2026-07-31");
  });
  it("名前に改行があっても、1つの物は1行に収まる", () => {
    const text = buildMonthlyReportText([sale("2026-07-01", 500, { productName: "紅茶|20袋\nギフト", category: "食|品", channel: "A|B" })], "2026-07");
    expect(text).toContain("\n1位 紅茶|20袋 ギフト（食|品）：¥500（数量 1）\n");
    expect(text).toContain("\nA|B：¥500（シェア 100.0%）\n");
  });
  it("素の文で書く（** や | --- | の記号を残さない）", () => {
    const text = buildMonthlyReportText(rows, "2026-07", { summary: { text: "定型文", source: "template" }, sourceName: "a.csv", notices: ["・知らせ"] });
    expect(text).not.toMatch(/\*\*|^#|\||^-{3}|_/m);
  });
  it("画面に出す知らせを、保存するファイルにも書く。知らせが無ければ節ごと出さない", () => {
    const head = "日付,チャネル,SKU,商品名,カテゴリ,数量,単価,売上,ステータス\n";
    const read = (body: string) => {
      const r = parseSalesCsv(head + body);
      if (!r.ok) throw new Error(r.error);
      return { rows: r.rows, skipped: r.skipped, notes: r.notes };
    };
    const a = { name: "a.csv", ...read("2026-07-01,Amazon,A,紅茶,食品,1,1000,1000,キャンセル\n7/2,Amazon,A,紅茶,食品,1,500,500,\n") };
    const d = makeDataset([a, { name: "b.csv", ...read("2026-07-02,楽天,A,Tシャツ,アパレル,1,2000,2000,発送済み\n") }], [{ name: "a2.csv", skipped: [] }]);
    const text = buildMonthlyReportText(d.rows, "2026-07", { notices: noticeLines(d), sourceName: d.sourceName });
    expect(text).toContain("データ：a.csv・b.csv");
    expect(text).toContain("■ 集計の注意（入れたCSV全体について）\n・1行を読み飛ばしました（集計に入っていません）\n\u3000a.csv 3行目：日付が読めません「7/2」\n・a.csv：2行目は、取り消しか返品の印が付いています。");
    expect(text).toContain("・a2.csvは、同じ中身のファイルがあるので足していません。\n・商品コードが同じで、名前が違う商品が1組あります。");
    const clean = makeDataset([{ name: "c.csv", ...read("2026-07-01,Amazon,A,紅茶,食品,1,1000,1000,\n") }]);
    expect(noticeLines(clean)).toEqual([]);
    expect(buildMonthlyReportText(clean.rows, "2026-07", { notices: noticeLines(clean) })).not.toContain("集計の注意");
  });
  it("定型文は「AI要約」と名乗らない", () => {
    expect(buildMonthlyReportText(rows, "2026-07", { summary: { text: "定型文", source: "template" } })).toContain("■ 要約\n定型文");
  });
});

describe("売上の無い日と月", () => {
  const gaps = [sale("2026-01-15", 100), sale("2026-06-01", 200), sale("2026-06-28", 300)];
  it("月別は、間の月を 0 で並べる", () => {
    expect(monthlyTrend(gaps).map((m) => [m.month, m.revenue])).toEqual([["2026-01", 100], ["2026-02", 0], ["2026-03", 0], ["2026-04", 0], ["2026-05", 0], ["2026-06", 500]]);
    expect(monthlyTrend([sale("2025-11-01", 1), sale("2026-02-01", 1)]).map((m) => m.month)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
  it("年の書き違いで間が空きすぎる時は、埋めない", () => {
    expect(monthlyTrend([sale("2026-07-01", 1), sale("9026-07-01", 1)])).toHaveLength(2);
    expect(monthlyTrend([])).toEqual([]);
  });
  it("日別は、間の日を 0 で並べ、データの前と後の日は出さない", () => {
    const june = dailyTrend(gaps, "2026-06");
    expect([june.length, june[0], june[1], june.at(-1)]).toEqual([28, { date: "2026-06-01", revenue: 200 }, { date: "2026-06-02", revenue: 0 }, { date: "2026-06-28", revenue: 300 }]);
    expect(dailyTrend(gaps, "2026-01").map((d) => d.date.slice(8)).join()).toBe(Array.from({ length: 17 }, (_, i) => i + 15).join());
  });
});

describe("チャネル名の書き方の違い", () => {
  it("大文字と小文字・全角と半角・空白の違いは、1つに束ねる", () => {
    const list = aggregateByChannel(["Amazon", "amazon", "Ａｍａｚｏｎ", "楽天 市場", "楽天市場"].map((channel) => sale("2026-07-01", 100, { channel })));
    expect(list.map((c) => [c.channel, c.revenue])).toEqual([["Amazon", 300], ["楽天 市場", 200]]);
  });
});

describe("比べる月が無い時", () => {
  it("保存するファイルに 0円と書かない", () => {
    const text = buildMonthlyReportText(rows, "2026-07");
    expect(text).toContain("前月比：+100.0%（前月: ¥1,000）");
    expect(text).toContain("前年同月比：前年同月のデータなし");
    expect(text).not.toContain("¥0");
  });
});

describe("前の月が返品だけの時", () => {
  it("小数の額が打ち消し合った月とは、率を出さない", () => {
    const june = [0.1, 0.2, -0.3].map((v) => sale("2026-06-01", v));
    expect(compareTotals([...june, sale("2026-07-01", 1000)], "2026-07").vsPrevMonth.deltaRate).toBeNull();
    expect(aggregateByChannel(june)[0].share).toBe(0);
    expect(formatYen(-0.4)).toBe("¥0");
  });
  it("率は出さず、データが無い月とは分ける", () => {
    const r = compareTotals([sale("2026-06-01", -300), sale("2026-07-01", 1000)], "2026-07");
    expect(r.vsPrevMonth).toMatchObject({ previous: -300, hasPrevious: true, deltaRate: null });
    expect(r.vsPrevYear).toMatchObject({ previous: 0, hasPrevious: false, deltaRate: null });
  });
});

describe("AI に送る会話", () => {
  const turns = (n: number, answer = "返事"): ChatEntry[] =>
    Array.from({ length: n }, (_, i): ChatEntry[] => [{ role: "user", content: `質問${i + 1}` }, { role: "assistant", content: answer }]).flat();
  it("何往復しても上限の中に収め、新しい方を残す", () => {
    for (const n of [0, 1, 9, 10, 11, 50]) {
      const sent = historyToSend(turns(n), "次");
      expect(sent.length).toBe(Math.min(n * 2 + 1, LIMITS.MAX_HISTORY_MESSAGES - 1));
      expect(sent[0].role).toBe("user");
      expect(sent.at(-1)).toEqual({ role: "user", content: "次" });
    }
    expect(historyToSend(turns(50), "次").at(-3)?.content).toBe("質問50");
  });
  it("長い返事が続いても、合計の字数に収める", () => {
    const sent = historyToSend(turns(9, "あ".repeat(7000)), "次");
    expect(sent.reduce((s, m) => s + m.content.length, 0)).toBeLessThanOrEqual(LIMITS.MAX_TOTAL_CHARS);
    expect(sent.length).toBe(9);
  });
  it("失敗した組は送らない", () => {
    const entries: ChatEntry[] = [...turns(1), { role: "user", content: "失敗した質問" }, { role: "assistant", content: "通信に失敗しました", failed: true }];
    expect(historyToSend(entries, "次").map((m) => m.content)).toEqual(["質問1", "返事", "次"]);
  });
});

describe("グラフの縦の目盛り", () => {
  // どれも recharts が実際に引く線の額。最後の額をその軸のいちばん大きい額とする
  const axis = (...ticks: number[]) => ticks.map((v) => formatAxisYen(v, Math.abs(ticks[ticks.length - 1])));
  it("額の小さい時も、線の額をそのまま出す", () => {
    expect(axis(0, 350, 700, 1050, 1400)).toEqual(["0", "350", "700", "1,050", "1,400"]);
    expect(axis(0, 5500, 11000, 16500, 22000)).toEqual(["0", "5,500", "11,000", "16,500", "22,000"]);
  });
  it("1本の軸の単位は1つだけ（10万円から万・1億円から億・1兆円から兆）", () => {
    expect(axis(0, 35000, 70000, 105000, 140000)).toEqual(["0", "3.5万", "7万", "10.5万", "14万"]);
    expect(axis(0, 600000, 1200000, 1800000, 2400000)).toEqual(["0", "60万", "120万", "180万", "240万"]);
    expect(axis(28_125_000, 56_250_000, 112_500_000)).toEqual(["0.28125億", "0.5625億", "1.125億"]);
    expect(axis(500_000_000_000, 1_000_000_000_000)).toEqual(["0.5兆", "1兆"]);
  });
  it("マイナスも同じ", () => {
    expect(axis(-12500, -1350000)).toEqual(["-1.25万", "-135万"]);
    expect(axis(-1500, -6000)).toEqual(["-1,500", "-6,000"]);
  });
});
