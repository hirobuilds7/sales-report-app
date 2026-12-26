// 画面の部品のうち、字と数だけで決まる所（2回目の指摘3・6・Low）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aggregateByChannel, formatShare } from "@/lib/aggregate";
import { isSendKey, tooLong } from "@/lib/chat-input";
import { pieSlices } from "@/lib/pie-slices";
import type { SalesRow } from "@/lib/types";

describe("相談の Enter", () => {
  const press = (more: object = {}, isComposing = false) =>
    isSendKey({ key: "Enter", shiftKey: false, keyCode: 13, nativeEvent: { isComposing }, ...more });
  it("日本語の変換中の Enter では送らない", () => {
    expect(press()).toBe(true);
    expect(press({ shiftKey: true })).toBe(false);
    expect(press({}, true)).toBe(false); // 変換中（Chrome・Edge・Firefox）
    expect(press({ keyCode: 229 })).toBe(false); // 変換を決めた Enter（Safari）
    expect(press({ key: "Process", keyCode: 229 }, true)).toBe(false);
  });
});

it("長すぎる質問は、送る前に知らせる（書いた文は欄に残る）", () => {
  expect(tooLong("あ".repeat(2000))).toBeNull();
  expect(tooLong("あ".repeat(2001))).toBe("2,001文字あります。2,000文字までに短くすると送れます。");
});

describe("チャネルが多い円グラフ", () => {
  const list = (n: number) => Array.from({ length: n }, (_, i) => ({ channel: `店${i + 1}`, revenue: 100 - i }));
  it("7つ以上は上位5と「その他」にまとめ、合計は変えない", () => {
    const { slices, rest } = pieSlices(list(12));
    expect(slices.map((s) => s.channel)).toEqual(["店1", "店2", "店3", "店4", "店5", "その他（7チャネル）"]);
    expect(rest).toHaveLength(7);
    expect(slices.reduce((s, c) => s + c.revenue, 0)).toBe(list(12).reduce((s, c) => s + c.revenue, 0));
  });
  it("6つまではそのまま", () => {
    expect(pieSlices(list(6))).toEqual({ slices: list(6), rest: [], notDrawn: [] });
  });
});

it("売上がマイナスのチャネルがあっても、シェアは100%を越えない", () => {
  const sale = (channel: string, revenue: number) => ({ channel, revenue, quantity: 1 }) as SalesRow;
  const share = (rows: SalesRow[]) => aggregateByChannel(rows).map((c) => [c.channel, formatShare(c.share)]);
  expect(share([sale("Amazon", 1000), sale("楽天", -500)])).toEqual([["Amazon", "100.0%"], ["楽天", "—"]]);
  expect(share([sale("Amazon", 750), sale("楽天", 250), sale("自社", 0)])).toEqual([["Amazon", "75.0%"], ["楽天", "25.0%"], ["自社", "0.0%"]]);
});

it("選ぶ欄の名前がある（画面読み上げで何の欄か分かる）", () => {
  const selects = readFileSync("src/app/report/page.tsx", "utf8").match(/<select[^>]*/g);
  expect(selects).toHaveLength(1);
  expect(selects?.[0]).toContain('aria-label="月を選ぶ"');
});

it("折れ線の吹き出しの名前がある（英語の列名を出さない）", () => {
  expect(readFileSync("src/components/charts/RevenueTrendChart.tsx", "utf8")).toMatch(/dataKey="revenue"\s+name="売上"/);
});
