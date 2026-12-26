import type { ChatMessage } from "./api-input";
import { LIMITS } from "./limits";

/** AI の返事が途中で切れた時に、サーバーが届いた分の後ろに足す一言 */
export const CUT_OFF = "\n\n（ここで返事が途切れました。もう一度お送りください。）";

/** failed＝AI の返事ではなく、画面に出したエラーの一言 */
export type ChatEntry = ChatMessage & { failed?: boolean };

/**
 * AI に送る会話を作る。質問と返事の組を新しい方から、サーバーの上限に収まる分だけ付ける
 * （長く続けても行き止まりにならない）。失敗した組は送らない。
 */
export function historyToSend(entries: ChatEntry[], question: string): ChatMessage[] {
  const sent: ChatMessage[] = [{ role: "user", content: question }];
  let chars = question.length;
  for (let i = entries.length - 2; i >= 0; i -= 2) {
    const [asked, answered] = [entries[i], entries[i + 1]];
    if (answered.failed || !answered.content.trim()) continue;
    chars += asked.content.length + answered.content.length;
    if (sent.length + 2 > LIMITS.MAX_HISTORY_MESSAGES || chars > LIMITS.MAX_TOTAL_CHARS) break;
    sent.unshift(
      { role: "user", content: asked.content },
      { role: "assistant", content: answered.content },
    );
  }
  return sent;
}
