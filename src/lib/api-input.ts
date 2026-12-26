/**
 * API に届いた本文の検査。AI に渡すのは、ここで形と長さを確かめて組み直した物だけ（届いた物をそのまま渡さない）。
 * プロンプトの長さ＝そのままトークン代なので、文字列以外の物が文字列の欄に入って長さの検査を抜けないようにする。
 */
import type { ComparisonStat } from "./aggregate";
import type { ContextPack } from "./context-pack";
import { clip } from "./fit-for-ai";
import { LIMITS } from "./limits";

const BAD_SHAPE = "送信されたデータの形式が正しくありません。";

export class BadInput extends Error {
  constructor(
    message = BAD_SHAPE,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** 本文を上限のバイト数まで読んで JSON にする */
export async function readJsonBody(req: Request): Promise<unknown> {
  const tooBig = new BadInput("送信されたデータが大きすぎます。", 413);
  if (Number(req.headers.get("content-length")) > LIMITS.MAX_BODY_BYTES) throw tooBig;
  const reader = req.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (reader) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > LIMITS.MAX_BODY_BYTES) {
      await reader.cancel();
      throw tooBig;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new BadInput();
  }
}

// ------------------------------------------------- 欄ごとの検査

function record(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadInput();
  return v as Record<string, unknown>;
}

function list(v: unknown, label: string, max: number): Record<string, unknown>[] {
  if (!Array.isArray(v)) throw new BadInput();
  if (v.length > max) throw new BadInput(`${label}の件数が上限（${max}件）を超えています。件数を絞ってお試しください。`);
  return v.map(record);
}

/** 数に直す。数として読めない物・桁が大きすぎる物は断る */
function num(v: unknown): number {
  const n = typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) ? Number(v) : NaN;
  if (!(Math.abs(n) <= Number.MAX_SAFE_INTEGER)) throw new BadInput();
  return n;
}

/** 件数。0以上の整数だけ */
function howMany(v: unknown): number {
  const n = num(v);
  if (n < 0 || !Number.isInteger(n)) throw new BadInput();
  return n;
}

const count = (n: number) => n.toLocaleString("ja-JP");

/** 名前の欄。長すぎれば断り、少し長い分は切り詰める */
function name(v: unknown, label: string): string {
  if (typeof v !== "string") throw new BadInput();
  if (v.length > LIMITS.MAX_INPUT_CHARS) {
    throw new BadInput(`${label}が長すぎます（${count(LIMITS.MAX_INPUT_CHARS)}文字まで）。現在 ${count(v.length)} 文字です。`);
  }
  return clip(v);
}

function month(v: unknown): string {
  if (typeof v !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new BadInput();
  return v;
}

function channels(v: unknown) {
  return list(v, "チャネル", LIMITS.MAX_CONTEXT_CHANNELS).map((c) => ({
    channel: name(c.channel, "チャネル名"),
    revenue: num(c.revenue),
    share: c.share === null ? null : num(c.share),
  }));
}

function topProducts(v: unknown) {
  return list(v, "商品", LIMITS.MAX_CONTEXT_PRODUCTS).map((p) => ({
    productName: name(p.productName, "商品名"),
    category: name(p.category, "カテゴリ名"),
    revenue: num(p.revenue),
    quantity: num(p.quantity),
  }));
}

// ------------------------------------------------- /api/chat

export type ChatMessage = { role: "user" | "assistant"; content: string };

function chatMessages(v: unknown): ChatMessage[] {
  if (!Array.isArray(v) || v.length === 0) throw new BadInput();
  if (v.length > LIMITS.MAX_HISTORY_MESSAGES) {
    throw new BadInput(`会話が長くなりすぎました（${LIMITS.MAX_HISTORY_MESSAGES / 2}往復まで）。ページを読み直してからお試しください。`);
  }
  const messages = v.map((m) => {
    const { role, content } = record(m);
    if (role !== "user" && role !== "assistant") throw new BadInput();
    if (typeof content !== "string" || !content.trim()) throw new BadInput();
    if (role === "user" && content.length > LIMITS.MAX_INPUT_CHARS) {
      throw new BadInput(
        `ご質問が長すぎます（1回あたり${count(LIMITS.MAX_INPUT_CHARS)}文字まで）。現在 ${count(content.length)} 文字です。短く分けてお送りください。`,
      );
    }
    if (role === "assistant" && content.length > LIMITS.MAX_ASSISTANT_CHARS) throw new BadInput();
    return { role, content } as ChatMessage;
  });
  if (messages.reduce((s, m) => s + m.content.length, 0) > LIMITS.MAX_TOTAL_CHARS) {
    throw new BadInput(`会話が長くなりすぎました（合計${count(LIMITS.MAX_TOTAL_CHARS)}文字まで）。ページを読み直してからお試しください。`);
  }
  return messages;
}

export function parseChatBody(v: unknown): { messages: ChatMessage[]; context: ContextPack } {
  const body = record(v);
  const messages = chatMessages(body.messages);
  const c = record(body.context);
  const months = list(c.months, "月次データ", LIMITS.MAX_CONTEXT_MONTHS).map((m) => ({ month: month(m.month), revenue: num(m.revenue) }));
  return {
    messages,
    context: {
      sourceName: name(c.sourceName, "データソース名"),
      rowCount: howMany(c.rowCount),
      months,
      monthCount: c.monthCount === undefined ? months.length : howMany(c.monthCount),
      channels: channels(c.channels),
      topProducts: topProducts(c.topProducts),
    },
  };
}

// ------------------------------------------------- /api/summarize

export type SummarizeInput = {
  month: string;
  total: number;
  prevMonth: Pick<ComparisonStat, "previous" | "hasPrevious" | "deltaRate">;
  prevYear: Pick<ComparisonStat, "previous" | "hasPrevious" | "deltaRate">;
  channels: ReturnType<typeof channels>;
  topProducts: ReturnType<typeof topProducts>;
};

export function parseSummarizeBody(v: unknown): SummarizeInput {
  const body = record(v);
  const compared = (x: unknown) => {
    const { previous, hasPrevious = true, deltaRate } = record(x);
    if (typeof hasPrevious !== "boolean") throw new BadInput();
    return { previous: num(previous), hasPrevious, deltaRate: deltaRate === null ? null : num(deltaRate) };
  };
  return {
    month: month(body.month),
    total: num(body.total),
    prevMonth: compared(body.prevMonth),
    prevYear: compared(body.prevYear),
    channels: channels(body.channels),
    topProducts: topProducts(body.topProducts),
  };
}
