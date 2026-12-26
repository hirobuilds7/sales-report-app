import type { SummarizeResult } from "@/app/api/summarize/route";
import { aggregateByChannel, aggregateByProduct, compareTotals, filterByMonth } from "./aggregate";
import { japaneseOr } from "./errors";
import { channelsForAi, productsForAi } from "./fit-for-ai";
import { LIMITS } from "./limits";
import type { SalesRow } from "./types";

export type SummaryState = {
  loading?: boolean;
  text?: string;
  source?: "ai" | "template";
  /** 定型文を出した訳 */
  note?: string;
  error?: string;
};

const NOTES = {
  off: "この見本では、いまAIの要約を止めています。上の文は、数字から作った定型文です。",
  failed: "AIの要約を作れませんでした。上の文は、数字から作った定型文です。少し待って「再生成」を押すと、もう一度試せます。",
};

/**
 * AI に要約を頼む。返事は、頼んだ月の名前を付けて put に渡す
 * （待っている間に画面の月が替わっても、別の月の所には入らない）。
 */
export async function requestSummary(
  rows: SalesRow[],
  month: string,
  put: (month: string, change: SummaryState) => void,
  send: typeof fetch = fetch,
): Promise<void> {
  put(month, { loading: true, error: undefined });
  const monthRows = filterByMonth(rows, month);
  const totals = compareTotals(rows, month);
  try {
    const res = await send("/api/summarize", {
      method: "POST",
      signal: AbortSignal.timeout(LIMITS.SCREEN_WAIT_MS),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        month,
        total: totals.total,
        prevMonth: totals.vsPrevMonth,
        prevYear: totals.vsPrevYear,
        channels: channelsForAi(aggregateByChannel(monthRows)),
        topProducts: productsForAi(aggregateByProduct(monthRows, 10)),
      }),
    });
    const data = (await res.json()) as SummarizeResult & { error?: string };
    if (!res.ok) throw new Error(data.error);
    put(month, {
      loading: false,
      text: data.summary,
      source: data.source,
      note: data.source === "template" ? NOTES[data.reason] : undefined,
    });
  } catch (e) {
    put(month, { loading: false, error: japaneseOr(e, "AI要約を作れませんでした。通信を確かめて、もう一度押してください。") });
  }
}
