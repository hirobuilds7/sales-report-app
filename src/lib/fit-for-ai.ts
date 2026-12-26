/**
 * AI の口（/api/chat・/api/summarize）の上限に合わせて、送る前に丸める。
 * 上限の値は limits.ts、断る側は api-input.ts。丸めた事は、AI に渡す文に出る。
 */
import type { ChannelAggregate, ProductAggregate } from "./aggregate";
import { cut } from "./cut";
import { LIMITS } from "./limits";

export const clip = (s: string) => (s.length > LIMITS.MAX_FIELD_CHARS ? `${cut(s, LIMITS.MAX_FIELD_CHARS - 1)}…` : s);

/** 新しい月を残す（古い順に並んだ物を受ける） */
export const newestMonths = <T>(months: T[]): T[] => months.slice(-LIMITS.MAX_CONTEXT_MONTHS);

/** 売上の多い順の上位を残し、残りは「その他」1つに足す */
export function channelsForAi(list: ChannelAggregate[]) {
  const keep = list.length > LIMITS.MAX_CONTEXT_CHANNELS ? LIMITS.MAX_CONTEXT_CHANNELS - 1 : list.length;
  const rest = list.slice(keep);
  const sent = list.slice(0, keep).map(({ channel, revenue, share }) => ({ channel: clip(channel), revenue, share }));
  if (rest.length > 0) {
    sent.push({
      channel: `その他（${rest.length}チャネルの合計）`,
      revenue: rest.reduce((s, c) => s + c.revenue, 0),
      share: rest.some((c) => c.share === null) ? null : rest.reduce((s, c) => s + (c.share ?? 0), 0),
    });
  }
  return sent;
}

export const productsForAi = (list: ProductAggregate[]) =>
  list.map((p) => ({ productName: clip(p.label), category: clip(p.category), revenue: p.revenue, quantity: p.quantity }));
