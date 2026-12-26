// 大きい CSV でも、AI の相談と要約がサーバーの上限に当たらない事。画面が作った本文を、そのままサーバーの検査に通す
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseChatBody, parseSummarizeBody } from "@/lib/api-input";
import { buildContextPack, contextPackToPromptText } from "@/lib/context-pack";
import { clip } from "@/lib/fit-for-ai";
import { LIMITS } from "@/lib/limits";
import { parseSalesCsv } from "@/lib/parse-csv";
import { requestSummary } from "@/lib/summary";
import type { SalesRow } from "@/lib/types";

const sale = (more: Partial<SalesRow>): SalesRow => ({
  date: "2026-07-01", channel: "Amazon", sku: "A", productName: "紅茶", category: "食品", quantity: 1, unitPrice: 1000, revenue: 1000, ...more,
});
const chatBody = (rows: SalesRow[], sourceName = "a.csv") =>
  parseChatBody(JSON.parse(JSON.stringify({ messages: [{ role: "user", content: "x" }], context: buildContextPack(rows, sourceName) }))).context;
const summaryBody = async (rows: SalesRow[]) => {
  let body: unknown;
  await requestSummary(rows, "2026-07", () => {}, async (_, init) => {
    body = JSON.parse(String(init?.body));
    return Response.json({ summary: "x", source: "ai" });
  });
  return parseSummarizeBody(body);
};
const months = (n: number) =>
  Array.from({ length: n }, (_, i) => sale({ date: `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, revenue: i + 1 }));
const channels = (n: number) => Array.from({ length: n }, (_, i) => sale({ channel: `店${i + 1}`, revenue: 100 - i }));

describe("大きい CSV でも、AI の口の上限に当たらない", () => {
  it("売上の無い月も、0円で渡す（画面のグラフと同じ並び）", () => {
    const pack = chatBody([sale({ date: "2026-01-05", revenue: 100 }), sale({ date: "2026-04-05", revenue: 50 })]);
    expect([pack.monthCount, pack.months.map((m) => m.revenue)]).toEqual([4, [100, 0, 0, 50]]);
  });
  it("61か月は新しい60か月に丸め、AI に渡す文に書く", () => {
    const pack = chatBody(months(61));
    expect([pack.months.length, pack.months[0].month, pack.months.at(-1)?.month]).toEqual([60, "2020-02", "2025-01"]);
    expect(contextPackToPromptText(pack)).toContain("月別売上（全61か月のうち新しい60か月。古い1か月は省略）:");
    expect(contextPackToPromptText(chatBody(months(60)))).toContain("\n月別売上:\n");
  });
  it("31チャネルは上位29と「その他」に丸め、合計は変えない（相談と要約の両方）", async () => {
    for (const list of [chatBody(channels(31)).channels, (await summaryBody(channels(31))).channels]) {
      expect(list).toHaveLength(30);
      expect(list.at(-1)).toMatchObject({ channel: "その他（2チャネルの合計）", revenue: 71 + 70 });
      expect(list.reduce((s, c) => s + c.revenue, 0)).toBe(channels(31).reduce((s, r) => s + r.revenue, 0));
    }
    expect(chatBody(channels(30)).channels.at(-1)?.channel).toBe("店30");
  });
  it("とても長い名前は切り詰めて送る", async () => {
    const long = "あ".repeat(3000);
    const rows = [sale({ channel: long, productName: long, category: long })];
    expect(chatBody(rows, long).topProducts[0].productName).toHaveLength(120);
    expect((await summaryBody(rows)).channels[0].channel).toHaveLength(120);
  });
  it("絵文字の途中で切らない", () => {
    for (const pad of [117, 118, 119, 120]) {
      const cut = clip("あ".repeat(pad) + "🎁".repeat(9));
      expect([pad, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut), cut.length <= LIMITS.MAX_FIELD_CHARS]).toEqual([pad, false, true]);
    }
  });
  it("AI の口が受けない大きさの数は、取り込みで飛ばして訳を出す", () => {
    const r = parseSalesCsv("日付,チャネル,商品名,数量,単価,売上\n2026-07-01,A,紅茶,1,1,9999999999999999\n2026-07-01,A,紅茶,999999999999,999999999999,\n");
    expect(r).toMatchObject({
      rows: [],
      skipped: [
        { line: 2, reason: "売上が大きすぎます「9999999999999999」" },
        { line: 3, reason: "売上（数量×単価）が大きすぎます" },
      ],
    });
  });
});

it("相談の例の問いは、どれも AI に渡す文だけで答えが出る（見本のデータ）", () => {
  const { rows } = parseSalesCsv(readFileSync("public/sample-sales.csv", "utf8")) as { rows: SalesRow[] };
  const text = contextPackToPromptText(buildContextPack(rows, "見本"));
  const yen = (s: string) => Number(s.replaceAll(",", ""));
  // いちばん売れている商品＝TOP10 の1番
  expect(text).toMatch(/商品別売上TOP10（期間合計）:\n1\. ウールニットカーディガン（アパレル）: ¥5,834,755/);
  // 売上がいちばん落ちた月＝月ごとの合計を、前の月と比べる
  const months = [...text.matchAll(/- (\d+年\d+月): ¥([\d,]+)/g)].map((m) => ({ month: m[1], revenue: yen(m[2]) }));
  const drops = months.slice(1).map((m, i) => ({ month: m.month, change: m.revenue - months[i].revenue }));
  expect(months).toHaveLength(24);
  expect(drops.reduce((a, b) => (b.change < a.change ? b : a)).change).toBeLessThan(0);
  // 売上の小さいチャネル＝シェアつきの一覧のいちばん下
  const shares = [...text.matchAll(/シェア([\d.]+)%/g)].map((m) => Number(m[1]));
  expect(shares).toHaveLength(3);
  expect(shares[2]).toBe(Math.min(...shares));
  // 来月どう動くべき＝上の3つと、いちばん新しい月の額
  expect(months.at(-1)).toEqual({ month: "2026年6月", revenue: 1753943 });
});

it("トップに書いた見本の行数は、見本のデータと同じ", () => {
  const { rows } = parseSalesCsv(readFileSync("public/sample-sales.csv", "utf8")) as { rows: SalesRow[] };
  expect(readFileSync("src/app/page.tsx", "utf8")).toContain(`サンプルデータ（${rows.length.toLocaleString("ja-JP")}行）`);
});
