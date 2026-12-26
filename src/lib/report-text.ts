import type { SalesRow } from "./types";
import type { SummaryState } from "./summary";
import {
  aggregateByChannel,
  aggregateByProduct,
  compareTotals,
  filterByMonth,
  formatCompare,
  formatMonth,
  formatShare,
  formatYen,
} from "./aggregate";

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 名前に改行が入っていても、1つの物が1行に収まるようにする */
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ");

type Extra = { summary?: SummaryState; notices?: string[]; sourceName?: string; now?: Date };

/** 「テキストで保存」の中身。メモ帳でもメールでもそのまま読めるように、記号の飾りの無い素の文で書く */
export function buildMonthlyReportText(
  rows: SalesRow[],
  month: string,
  { summary, notices = [], sourceName = "", now = new Date() }: Extra = {},
): string {
  const monthRows = filterByMonth(rows, month);
  const totals = compareTotals(rows, month);
  const channels = aggregateByChannel(monthRows);
  const products = aggregateByProduct(monthRows, 10);
  const orderCount = monthRows.length;
  const avgOrder = orderCount > 0 ? totals.total / orderCount : 0;

  const section = (title: string, lines: string[]) => ["", `■ ${title}`, ...lines];
  return [
    `${formatMonth(month)} 売上レポート`,
    "",
    `発行日：${new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10)}`,
    ...(sourceName ? [`データ：${oneLine(sourceName)}`] : []),
    ...(notices.length > 0 ? section("集計の注意（入れたCSV全体について）", notices.map(oneLine)) : []),
    ...section("サマリ", [
      `売上合計：${formatYen(totals.total)}`,
      `前月比：${formatCompare(totals.vsPrevMonth, "前月")}`,
      `前年同月比：${formatCompare(totals.vsPrevYear, "前年同月")}`,
      `売上の件数：${orderCount.toLocaleString()}件（CSVの行の数）`,
      `1件あたりの平均：${formatYen(avgOrder)}`,
    ]),
    ...(summary?.text ? section(summary.source === "ai" ? "AI要約" : "要約", [summary.text]) : []),
    ...section("チャネル別売上", channels.map((c) => `${oneLine(c.channel)}：${formatYen(c.revenue)}（シェア ${formatShare(c.share)}）`)),
    ...section(
      "商品別売上 TOP10",
      products.map((p, i) => `${i + 1}位 ${oneLine(p.label)}（${oneLine(p.category)}）：${formatYen(p.revenue)}（数量 ${p.quantity.toLocaleString()}）`),
    ),
    "",
    "このレポートは、売上集計と月次レポートの見本のツールで作りました。",
    "",
  ].join("\n");
}
