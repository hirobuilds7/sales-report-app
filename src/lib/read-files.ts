import { japaneseOr } from "./errors";
import { decodeCsv, parseSalesCsv } from "./parse-csv";
import type { SalesFile } from "./types";

/**
 * 入れられたファイルを全部読む。1つでも読めない物があれば、どれも入れずに訳を返す
 * （足りないまま集計した額を、全部の合計だと思わせないように）。
 */
export async function readSalesFiles(
  files: Pick<File, "name" | "arrayBuffer">[],
): Promise<{ ok: true; files: SalesFile[] } | { ok: false; errors: string[] }> {
  const read: SalesFile[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const bytes = await file.arrayBuffer().catch(() => null); // フォルダ・消えたファイル（ブラウザの訳は英語）
    if (!bytes) {
      errors.push(`${file.name}：ファイルを開けませんでした。フォルダではなく、CSVのファイルを選んでください。`);
      continue;
    }
    try {
      const result = parseSalesCsv(decodeCsv(bytes));
      if (!result.ok) throw new Error(result.error);
      if (result.rows.length === 0) {
        const why = result.skipped[0];
        throw new Error(`集計できる行がありませんでした。${why ? `${why.line}行目：${why.reason}` : ""}`);
      }
      read.push({ name: file.name, rows: result.rows, skipped: result.skipped, notes: result.notes });
    } catch (e) {
      errors.push(`${file.name}：${japaneseOr(e, "CSVとして読めませんでした。中身を確かめて、もう一度入れてください。")}`);
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, files: read };
}
