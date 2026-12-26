import type { SalesRow } from "./types";
import {
  aggregateByChannel,
  aggregateByProduct,
  formatMonth,
  formatShare,
  monthlyTrend,
} from "./aggregate";
import { channelsForAi, clip, newestMonths, productsForAi } from "./fit-for-ai";

export type ContextPack = {
  sourceName: string;
  rowCount: number;
  /** 新しい月だけ（上限まで） */
  months: { month: string; revenue: number }[];
  /** 丸める前の月の数 */
  monthCount: number;
  channels: { channel: string; revenue: number; share: number | null }[];
  topProducts: { productName: string; category: string; revenue: number; quantity: number }[];
};

export function buildContextPack(rows: SalesRow[], sourceName: string): ContextPack {
  // 売上の無い月も0円で渡す＝画面のグラフと同じ月の並び
  const months = monthlyTrend(rows).map((m) => ({
    month: m.month,
    revenue: m.revenue,
  }));
  return {
    sourceName: clip(sourceName),
    rowCount: rows.length,
    months: newestMonths(months),
    monthCount: months.length,
    channels: channelsForAi(aggregateByChannel(rows)),
    topProducts: productsForAi(aggregateByProduct(rows, 10)),
  };
}

export function contextPackToPromptText(pack: ContextPack): string {
  const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
  const lines: string[] = [];
  lines.push(`データソース: ${pack.sourceName}（${pack.rowCount.toLocaleString()}件）`);
  lines.push("");
  const [sent, all] = [pack.months.length, pack.monthCount];
  lines.push(all > sent ? `月別売上（全${all}か月のうち新しい${sent}か月。古い${all - sent}か月は省略）:` : "月別売上:");
  for (const m of pack.months) {
    lines.push(`- ${formatMonth(m.month)}: ${yen(m.revenue)}`);
  }
  lines.push("");
  lines.push("チャネル別売上（期間合計）:");
  for (const c of pack.channels) {
    lines.push(`- ${c.channel}: ${yen(c.revenue)}（シェア${formatShare(c.share)}）`);
  }
  lines.push("");
  lines.push("商品別売上TOP10（期間合計）:");
  pack.topProducts.forEach((p, i) => {
    lines.push(`${i + 1}. ${p.productName}（${p.category}）: ${yen(p.revenue)} / 数量${p.quantity.toLocaleString()}`);
  });
  return lines.join("\n");
}
