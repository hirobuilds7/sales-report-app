import { lookAlikes } from "./aggregate";
import { fileNames, overlaps } from "./dataset";
import type { SalesDataset } from "./types";

const MAX = 200;

/** 集計に入っていない行・売上の額の出し方・足していないファイル・分けて数えた似た商品。画面と、保存するファイルの両方で使う */
export function noticesOf(dataset: SalesDataset | null) {
  if (!dataset) return { skipped: [], notes: [], same: "", sameCode: [], sameName: [] };
  const { files, sameFiles, rows } = dataset;
  const sources = [...files, ...sameFiles];
  return {
    skipped: sources.flatMap((f) => f.skipped.map((s) => `${sources.length > 1 ? `${f.name} ` : ""}${s.line}行目：${s.reason}`)),
    notes: [...overlaps(files), ...files.flatMap((f) => (f.notes ?? []).map((n) => (files.length > 1 ? `${f.name}：${n}` : n)))],
    same: sameFiles.length > 0 ? `${fileNames(sameFiles.map((f) => f.name))}は、同じ中身のファイルがあるので足していません。` : "",
    ...lookAlikes(rows),
  };
}

export const skippedTitle = (n: number) => `${n.toLocaleString()}行を読み飛ばしました（集計に入っていません）`;
export const alikeTitle = (what: "sameCode" | "sameName", n: number) =>
  `${what === "sameCode" ? "商品コードが同じで、名前が違う" : "名前が同じで、商品コードが違う"}商品が${n.toLocaleString()}組あります。別の商品として数えています。`;

/** 保存するファイルに書く形。知らせごとに「・」で始め、中身は字を下げて並べる */
export function noticeLines(dataset: SalesDataset): string[] {
  const { skipped, notes, same, sameCode, sameName } = noticesOf(dataset);
  const list = (items: string[], unit: string) => [
    ...items.slice(0, MAX).map((s) => `\u3000${s}`),
    ...(items.length > MAX ? [`\u3000ほか${(items.length - MAX).toLocaleString()}${unit}`] : []),
  ];
  return [
    ...(skipped.length > 0 ? [`・${skippedTitle(skipped.length)}`, ...list(skipped, "行")] : []),
    ...notes.map((n) => `・${n}`),
    ...(same ? [`・${same}`] : []),
    ...(sameCode.length > 0 ? [`・${alikeTitle("sameCode", sameCode.length)}`, ...list(sameCode, "組")] : []),
    ...(sameName.length > 0 ? [`・${alikeTitle("sameName", sameName.length)}`, ...list(sameName, "組")] : []),
  ];
}
