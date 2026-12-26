import Anthropic from "@anthropic-ai/sdk";
import { BadInput, parseChatBody, readJsonBody, type ChatMessage } from "@/lib/api-input";
import { CUT_OFF } from "@/lib/chat-history";
import { contextPackToPromptText } from "@/lib/context-pack";
import { hangUpSignal } from "@/lib/hang-up";
import { LIMITS } from "@/lib/limits";
import { badRequestText, checkRateLimit, rateLimitTextResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MODEL_ID = process.env.CHAT_MODEL ?? "claude-sonnet-4-6";

const SYSTEM_PROMPT = `あなたは小売EC事業者の売上データを読み解く経営アドバイザーです。
ユーザーから送られた売上データ（月別・チャネル別・商品別TOP10）を文脈にして、
質問に的確な日本語で答えてください。

ルール:
- 数字を出す時は本文中のデータの値のみを使う。推測値や架空の数字は出さない。
- 「来月の打ち手」「売上の落ちた月」「注意点」のように具体的に答える。
- チャネル別と商品別は期間の合計だけなので、どの商品・チャネルが伸びたか、なぜ伸びたかは「データだけからは判断できません」と答える。
- 余計な前置きや謙遜はせず、結論から書く。
- 1〜3段落程度の長さに収める。
- データに含まれない情報（在庫・広告費・コスト等）は「データだけからは判断できません」と素直に答える。
- 画面は字をそのまま出すので、「**」「#」「|」などの記号の飾りは使わず、ふつうの文で書く。`;

/** 画面に出す一言（AI 側のエラーの中身は出さず、サーバーのログに残す） */
const OFF = "この見本では、いまAIの相談を止めています。チャネル別の売上・商品TOP10・月別の推移は、ダッシュボードでご覧いただけます。";
const FAILED = "AIから返事をもらえませんでした。少し待ってから、もう一度お送りください。";
const TOO_LONG = "\n\n（長くなったので、ここで切れています。「続きを教えて」と送ると続きを答えます。）";

const REFUSED = "\n\n（この質問には、これ以上答えられません。聞き方を変えて、もう一度お送りください。）";

const TEXT_HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };

async function* answer(apiKey: string, system: string, messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string, void> {
  const stream = new Anthropic({ apiKey, maxRetries: 0 }).messages.stream({ model: MODEL_ID, max_tokens: 1200, system, messages }, { signal });
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
    if (event.type === "message_delta" && event.delta.stop_reason === "max_tokens") yield TOO_LONG;
    if (event.type === "message_delta" && event.delta.stop_reason === "refusal") yield REFUSED;
  }
}

export async function POST(req: Request) {
  // 1) 形と長さの検査（AI を呼ぶ前＝無料で弾く。回数もまだ消費させない）
  let body: ReturnType<typeof parseChatBody>;
  try {
    body = parseChatBody(await readJsonBody(req));
  } catch (e) {
    if (e instanceof BadInput) return badRequestText(e);
    throw e;
  }

  // 2) 回数制限（IP/分・IP/日・デモ全体/日）＝定数は src/lib/limits.ts
  const verdict = await checkRateLimit(req);
  if (!verdict.ok) return rateLimitTextResponse(verdict);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return new Response(OFF, { status: 503, headers: TEXT_HEADERS });

  const system = `${SYSTEM_PROMPT}\n\n以下が現在ユーザーが扱っている売上データです:\n\n${contextPackToPromptText(body.context)}`;
  // 相手が切ったら AI の呼び出しも止める（利用料を守る）
  const cancelled = new AbortController();
  const hungUp = AbortSignal.any([hangUpSignal(req), cancelled.signal]);
  const silent = new AbortController();
  const parts = answer(apiKey, system, body.messages, AbortSignal.any([hungUp, silent.signal]));
  /** 次の字を待つ。AI が黙ったままなら呼び出しを止める（画面が「考え中…」のまま止まらないように） */
  const next = async () => {
    const timer = setTimeout(() => silent.abort(), LIMITS.AI_WAIT_MS);
    try {
      return await parts.next();
    } finally {
      clearTimeout(timer);
    }
  };

  // 最初の字が届いてから 200 を返す＝呼び出しの失敗は 502 で返せる
  let first: string;
  try {
    const part = await next();
    if (part.done) throw new Error("AI の返事が空");
    first = part.value;
  } catch (e) {
    console.error("AIの相談に失敗", e);
    return new Response(FAILED, { status: 502, headers: TEXT_HEADERS });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(first));
      try {
        for (let part = await next(); !part.done; part = await next()) controller.enqueue(encoder.encode(part.value));
      } catch (e) {
        if (hungUp.aborted) {
          if (!cancelled.signal.aborted) controller.close(); // 読む相手がもういない
          return;
        }
        console.error("AIの相談が途中で失敗", e);
        controller.enqueue(encoder.encode(CUT_OFF));
      }
      controller.close();
    },
    cancel() {
      cancelled.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "Connection": "keep-alive",
    },
  });
}
