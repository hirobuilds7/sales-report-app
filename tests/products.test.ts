// 商品の束ね方（2回目の指摘1・2）。鍵は src/lib/aggregate.ts の productKeys の1か所で決める
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aggregateByProduct, lookAlikes } from "@/lib/aggregate";
import { buildContextPack, contextPackToPromptText } from "@/lib/context-pack";
import { parseSalesCsv } from "@/lib/parse-csv";
import { buildMonthlyReportText } from "@/lib/report-text";

const FULL = "日付,チャネル,SKU,商品名,数量,単価\n";
const FIVE = "日付,チャネル,商品名,数量,単価\n";
const read = (...csvs: string[]) =>
  csvs.flatMap((csv) => {
    const r = parseSalesCsv(csv);
    if (!r.ok) throw new Error(r.error);
    return r.rows;
  });
const top = (rows: ReturnType<typeof read>) => aggregateByProduct(rows).map((p) => [p.productName, p.sku, p.revenue]);

describe("SKU の列が無い CSV", () => {
  const rows = read(FIVE + "2026-07-01,Amazon,紅茶,1,1000\n2026-07-01,楽天,紅茶,1,1000\n2026-07-01,楽天,豆,1,1500\n");
  it("同じ商品はチャネルをまたいで1つに束ねる", () => {
    expect(top(rows)).toEqual([["紅茶", "", 2000], ["豆", "", 1500]]);
  });
  it("保存するファイルと AI に渡す文でも、同じ順位になる", () => {
    expect(buildMonthlyReportText(rows, "2026-07")).toContain("1位 紅茶（未分類）：¥2,000（数量 2）\n2位 豆（");
    expect(contextPackToPromptText(buildContextPack(rows, "a.csv"))).toContain("1. 紅茶（未分類）: ¥2,000 / 数量2\n2. 豆");
  });
  it("SKU のある店と無い店を合わせても、名前が同じなら1つ（入れる順は問わない）", () => {
    const amazon = FULL + "2026-07-01,Amazon,A-1,紅茶,1,1000\n", rakuten = FIVE + "2026-07-01,楽天,紅茶,1,500\n";
    expect(top(read(amazon, rakuten))).toEqual([["紅茶", "A-1", 1500]]);
    expect(top(read(rakuten, amazon))).toEqual([["紅茶", "A-1", 1500]]);
  });
});

describe("店どうしで商品コードが重なる CSV", () => {
  const rows = read(FULL + "2026-07-01,Amazon,1001,紅茶,1,1000\n", FULL + "2026-07-01,楽天,1001,Tシャツ,1,5000\n");
  it("コードが同じでも、名前が違えば別の商品として数え、画面で知らせる", () => {
    expect(top(rows)).toEqual([["Tシャツ", "1001", 5000], ["紅茶", "1001", 1000]]);
    expect(lookAlikes(rows)).toEqual({ sameCode: ["1001：紅茶／Tシャツ"], sameName: [] });
  });
  it("全角半角・大文字小文字・空白の違いだけなら、同じ商品と見る", () => {
    const same = read(FULL + "2026-07-01,Amazon,apr-1,Tシャツ 白,1,1000\n2026-07-01,楽天,ＡＰＲ-1,Ｔシャツ\u3000白,1,500\n");
    expect(top(same)).toEqual([["Tシャツ 白", "apr-1", 1500]]);
    expect(lookAlikes(same)).toEqual({ sameCode: [], sameName: [] });
  });
  it("名前が同じでコードが違う商品も分けて数え、画面で知らせ、文ではコードを付ける", () => {
    const sizes = read(FULL + "2026-07-01,Amazon,S,Tシャツ,1,2000\n2026-07-01,Amazon,M,Tシャツ,1,1000\n", FIVE + "2026-07-01,楽天,Tシャツ,1,500\n");
    expect(top(sizes)).toEqual([["Tシャツ", "S", 2000], ["Tシャツ", "M", 1000], ["Tシャツ", "", 500]]);
    expect(lookAlikes(sizes)).toEqual({ sameCode: [], sameName: ["Tシャツ：S／M／コードなし"] });
    expect(buildMonthlyReportText(sizes, "2026-07")).toContain("1位 Tシャツ（S）（未分類）：¥2,000（数量 1）\n2位 Tシャツ（M）（");
  });
});

it("同梱の見本は、商品の数が変わらず、知らせも出ん", () => {
  const rows = read(readFileSync("public/sample-sales.csv", "utf8"));
  expect(aggregateByProduct(rows, 99)).toHaveLength(20);
  expect(lookAlikes(rows)).toEqual({ sameCode: [], sameName: [] });
});
