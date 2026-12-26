import { parseDate } from "./parse-csv";
import type { SalesDataset, SalesFile, SalesRow, SameFile, SkippedRow } from "./types";

export const SAMPLE_NAME = "sample-sales.csv（デモ）";

export function isSample(d: SalesDataset): boolean {
  return d.files[0]?.name === SAMPLE_NAME;
}

/** 自分で入れたCSV（見本は数えない） */
export const ownFiles = (d: SalesDataset | null): SalesFile[] => (d && !isSample(d) ? d.files : []);

/** 「a.csv・b.csv・c.csv ほか2件」 */
export function fileNames(names: string[]): string {
  const rest = names.length - 3;
  return names.slice(0, 3).join("・") + (rest > 0 ? ` ほか${rest}件` : "");
}

/** ファイルを足し合わせる。中身（読めた行）が全部同じファイルは、名前が違っても2回数えない。一部だけ重なるファイルは overlaps で知らせる */
export function mergeFiles(current: SalesFile[], incoming: SalesFile[]): { files: SalesFile[]; sameFiles: SameFile[] } {
  const files = [...current];
  const seen = new Map(current.map((f) => [JSON.stringify(f.rows), f]));
  const sameFiles: SameFile[] = [];
  for (const f of incoming) {
    const content = JSON.stringify(f.rows);
    const counted = seen.get(content);
    if (counted) {
      const same = JSON.stringify(counted.skipped) === JSON.stringify(f.skipped);
      sameFiles.push({ name: f.name, skipped: same ? [] : f.skipped });
      continue;
    }
    seen.set(content, f);
    files.push(f);
  }
  return { files, sameFiles };
}

/**
 * 期間の重なる書き出しなど、両方にある日の行が半分以上（少ない方から見て）同じ組。月のうち数日だけの重なりも見つける。
 * 同じ日に同じ物が売れた行と見分けが付かないので、減らさずに知らせる
 */
export function overlaps(files: SalesFile[], what = "両方を数えています。期間が重なっていないか確かめてください。"): string[] {
  if (files.length < 2) return [];
  const days = files.map((f) => new Set(f.rows.map((r) => r.date)));
  const onDaysOf = (f: SalesFile, shared: Set<string>) => f.rows.filter((r) => shared.has(r.date)).map((r) => JSON.stringify(r));
  return files.flatMap((file, i) =>
    files.slice(0, i).flatMap((before, j) => {
      const [mine, other] = [onDaysOf(file, days[j]), onDaysOf(before, days[i])];
      const left = new Map<string, number>();
      for (const r of other) left.set(r, (left.get(r) ?? 0) + 1);
      const same = mine.filter((r) => {
        const n = left.get(r) ?? 0;
        if (n > 0) left.set(r, n - 1);
        return n > 0;
      }).length;
      if (same === 0 || same * 2 < Math.min(mine.length, other.length)) return [];
      return [`${before.name}と${file.name}に、同じ行が${same.toLocaleString()}行あります。${what}`];
    }),
  );
}

export function makeDataset(files: SalesFile[], sameFiles: SameFile[] = [], loadedAt = new Date().toISOString()): SalesDataset {
  return {
    files,
    sameFiles,
    loadedAt,
    rows: files.flatMap((f) => f.rows),
    sourceName: fileNames(files.map((f) => f.name)),
  };
}

// ------------------------------------------------- ブラウザの中への保存

/** v1 は金額と日付を読み違えた行、v2 は商品コードの代わりに「商品名-チャネル」が入った行、v3 は「売上高」などの列を捨てて 数量×単価 にした行が残っているので引き継がない */
const OLD_KEYS = ["sales-report-app:dataset", "sales-report-app:dataset:v2", "sales-report-app:dataset:v3"];
export const STORAGE_KEY = "sales-report-app:dataset:v4";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const listOf = <T>(v: unknown, ok: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(ok);
const isSkipped = (v: unknown): v is SkippedRow => isRecord(v) && typeof v.line === "number" && typeof v.reason === "string";
const isRow = (v: unknown): v is SalesRow =>
  isRecord(v) &&
  typeof v.date === "string" && parseDate(v.date) === v.date &&
  [v.channel, v.sku, v.productName, v.category].every((x) => typeof x === "string") &&
  [v.quantity, v.unitPrice, v.revenue].every((x) => typeof x === "number");
const isSameFile = (v: unknown): v is SameFile => isRecord(v) && typeof v.name === "string" && listOf(v.skipped, isSkipped);
const isText = (v: unknown): v is string => typeof v === "string";
const isFile = (v: unknown): v is SalesFile => isSameFile(v) && listOf((v as SalesFile).notes ?? [], isText) && listOf((v as SalesFile).rows, isRow) && (v as SalesFile).rows.length > 0;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readStored(storage: () => Store): SalesDataset | null {
  try {
    OLD_KEYS.forEach((k) => storage().removeItem(k));
    const saved: unknown = JSON.parse(storage().getItem(STORAGE_KEY) ?? "null");
    if (!isRecord(saved) || !listOf(saved.files, isFile) || saved.files.length === 0) return null;
    if (!listOf(saved.sameFiles, isSameFile) || typeof saved.loadedAt !== "string") return null;
    return makeDataset(saved.files, saved.sameFiles, saved.loadedAt);
  } catch {
    return null; // 保存が使えないブラウザ・壊れた中身
  }
}

/** 保存できたら true。できない時は前のデータを消す（読み直した時に別のCSVへ戻らないように） */
export function writeStored(storage: () => Store, d: SalesDataset | null): boolean {
  try {
    storage().removeItem(STORAGE_KEY);
    if (d) storage().setItem(STORAGE_KEY, JSON.stringify({ files: d.files, sameFiles: d.sameFiles, loadedAt: d.loadedAt }));
    return true;
  } catch {
    return false;
  }
}
