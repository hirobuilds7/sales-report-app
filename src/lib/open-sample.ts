import { makeDataset, ownFiles, SAMPLE_NAME } from "@/lib/dataset";
import { parseSalesCsv } from "@/lib/parse-csv";
import { currentDataset, setDataset } from "@/lib/store";
import type { SalesDataset } from "@/lib/types";

// 見本の売上CSVを読み込んで画面に渡す（トップの入口と、データの無い頁の入口で同じ物を使う）。読めた行数を返す。
// 自分のCSVが入っている時は、何もせずに null を返す（黙って上書きしない）。入れ替えると決めた時は、その消してよいデータを replace に渡す
export async function openSample(replace: SalesDataset | null = null): Promise<number | null> {
  const inTheWay = () => ownFiles(currentDataset()).length > 0 && currentDataset() !== replace;
  if (inTheWay()) return null;
  const res = await fetch("/sample-sales.csv");
  if (!res.ok) throw new Error(`サンプル読込失敗: ${res.status}`);
  const result = parseSalesCsv(await res.text());
  if (!result.ok) throw new Error(result.error);
  if (inTheWay()) return null; // 待っている間に入れた時
  setDataset(makeDataset([{ name: SAMPLE_NAME, rows: result.rows, skipped: result.skipped }]));
  return result.rows.length;
}
