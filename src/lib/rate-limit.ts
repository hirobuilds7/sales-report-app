/**
 * 公開デモ用の回数制限（2026-09-20 追加・2026-12-24 数え方を作り直し）
 * ------------------------------------------------------------------
 * 目的＝`/api/chat` `/api/summarize` が無制限に叩かれて Anthropic API 代が
 *       青天井になるのを防ぐ。
 *
 * 実装の型＝席は src/lib/seats.ts の takeSeats() で、読んでから書くまでに await を挟まずに取る。
 *   Workers ＝ Durable Object（src/lib/rate-limiter-do.ts）の1か所で数える。isolate・拠点が分かれても同じ数を見る。
 *   Node（`npm run dev`・`npm start`）＝1つのプロセスだけなのでメモリで数える。
 *   Durable Object が使えない時は通さない（利用料を守る側に倒す）。
 *
 * 前の形（メモリ＋Cache API）は、数を読む → await → 足して書く、だった。鍵が無い時は1本がすぐ返るので
 * 並べて撃っても守れているように見えたが、鍵を入れて AI の返事を待つ形にすると全部通った（150本中150本）。
 *
 * これとは別に、Anthropic Console の月額上限も設定しておく。
 * 数値を変えるときは src/lib/limits.ts だけ触る。
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { BadInput } from "./api-input";
import { LIMITS } from "./limits";
import { takeSeats, type Seat } from "./seats";

/** 日次ウィンドウの区切りを日本時間の 0:00 に合わせる（UTC 0:00 ＝ JST 9:00 だと分かりにくい） */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Rule = {
  /** バケット名（ログ・ヘッダ用） */
  name: string;
  /** 数える単位＝IP アドレス or "all"（デモ全体） */
  scope: string;
  windowMs: number;
  /** ウィンドウ開始をずらす量（日次は JST 0:00 起点） */
  offsetMs: number;
  limit: number;
  /** 超過時に利用者へ出す日本語メッセージ */
  message: string;
};

export type RateLimitVerdict =
  | { ok: true }
  | { ok: false; rule: Rule; retryAfterSec: number };

// ------------------------------------------------------------ 数の置き場

/** Node ではここが正本。Workers では「もう埋まった」と分かった枠だけを覚える（止めた相手のために毎回 Durable Object を呼ばない） */
const memory = new Map<string, { count: number; resetAt: number }>();
const memoryStore = {
  get: (key: string) => memory.get(key)?.count ?? 0,
  set: (key: string, count: number, resetAt: number) => void memory.set(key, { count, resetAt }),
};

function sweepMemory(now: number): void {
  if (memory.size < 2000) return;
  for (const [k, v] of memory) {
    if (v.resetAt <= now) memory.delete(k);
  }
}

type LimiterNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { take(seats: Seat[]): Promise<number> };
};

/** Workers の時だけ Durable Object を返す。Node では null＝メモリで数える */
function limiterNamespace(): LimiterNamespace | null {
  // 環境（getCloudflareContext）の有る無しで見ると、手元に偽の環境を入れた時に、動かない Durable Object を呼んでしまう
  // ＝動いている場所の名前で見分ける
  if (globalThis.navigator?.userAgent !== "Cloudflare-Workers") return null;
  const env = getCloudflareContext().env as { RATE_LIMITER?: LimiterNamespace };
  if (!env.RATE_LIMITER) throw new Error("wrangler.jsonc に RATE_LIMITER が無い");
  return env.RATE_LIMITER;
}

// ------------------------------------------------------------ 本体

/** Durable Object が使えない時の一言（通さない） */
const UNAVAILABLE: Rule = {
  name: "unavailable",
  scope: "all",
  windowMs: MINUTE_MS,
  offsetMs: 0,
  limit: 0,
  message: "ただいまAI機能を受け付けられません。1分ほど待ってからもう一度お試しください。",
};

/** 固定ウィンドウ方式。全部の枠に空きがある時だけ、まとめて1つずつ取る */
async function consume(rules: Rule[]): Promise<RateLimitVerdict> {
  const now = Date.now();
  sweepMemory(now);
  const seats: Seat[] = rules.map((rule) => {
    const windowStart = Math.floor((now + rule.offsetMs) / rule.windowMs) * rule.windowMs - rule.offsetMs;
    return { key: `${rule.name}|${rule.scope}|${windowStart}`, limit: rule.limit, resetAt: windowStart + rule.windowMs };
  });

  let full: number;
  try {
    const ns = limiterNamespace();
    if (!ns) {
      full = takeSeats(memoryStore, seats);
    } else {
      full = seats.findIndex((s) => memoryStore.get(s.key) >= s.limit);
      if (full < 0) {
        full = await ns.get(ns.idFromName("all")).take(seats);
        if (full >= 0) memoryStore.set(seats[full].key, seats[full].limit, seats[full].resetAt);
      }
    }
  } catch (e) {
    console.error("回数制限が使えない", e);
    return { ok: false, rule: UNAVAILABLE, retryAfterSec: 60 };
  }
  if (full < 0) return { ok: true };
  return { ok: false, rule: rules[full], retryAfterSec: Math.max(1, Math.ceil((seats[full].resetAt - now) / 1000)) };
}

/** Cloudflare が付ける実クライアント IP。取れない時は "unknown"（全員1バケット＝安全側） */
export function clientIp(req: Request): string {
  const h = req.headers;
  const cf = h.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return h.get("x-real-ip")?.trim() || "unknown";
}

/** 回数を数える単位。IPv6 は先頭 /64（同じ回線の中でアドレスを替えて上限を越えられないように）。IPv4 はそのまま */
export function ipBucket(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** AI を呼ぶ手前で1回だけ呼ぶ。通れば内部カウンタが +1 される */
export async function checkRateLimit(req: Request): Promise<RateLimitVerdict> {
  const ip = ipBucket(clientIp(req));
  return consume([
    {
      name: "ip-minute",
      scope: ip,
      windowMs: MINUTE_MS,
      offsetMs: 0,
      limit: LIMITS.IP_PER_MINUTE,
      message: `アクセスが集中しています。1分ほど待ってからもう一度お試しください。（公開サンプルのため、AI機能は1分あたり${LIMITS.IP_PER_MINUTE}回までに制限しています）`,
    },
    {
      name: "ip-day",
      scope: ip,
      windowMs: DAY_MS,
      offsetMs: JST_OFFSET_MS,
      limit: LIMITS.IP_PER_DAY,
      message: `本日のAI機能のご利用が上限に達しました。（公開サンプルのため1日${LIMITS.IP_PER_DAY}回まで）明日またお試しください。ダッシュボードとレポートの集計はこのまま全機能ご利用いただけます。`,
    },
    {
      name: "global-day",
      scope: "all",
      windowMs: DAY_MS,
      offsetMs: JST_OFFSET_MS,
      limit: LIMITS.GLOBAL_PER_DAY,
      message: `本日のAI機能の公開枠（全体で1日${LIMITS.GLOBAL_PER_DAY}回）を使い切りました。明日またお試しください。ダッシュボードとレポートの集計はこのまま全機能ご利用いただけます。`,
    },
  ]);
}

function limitHeaders(v: Extract<RateLimitVerdict, { ok: false }>): Record<string, string> {
  return {
    "Retry-After": String(v.retryAfterSec),
    "X-RateLimit-Scope": v.rule.name,
    "X-RateLimit-Limit": String(v.rule.limit),
    "Cache-Control": "no-store",
  };
}

/** `/api/summarize` 用＝クライアントが `data.error` を読む形 */
export function rateLimitJsonResponse(v: Extract<RateLimitVerdict, { ok: false }>): Response {
  return Response.json(
    { error: v.rule.message },
    { status: 429, headers: limitHeaders(v) },
  );
}

/** `/api/chat` 用＝クライアントが本文をそのまま読む形 */
export function rateLimitTextResponse(v: Extract<RateLimitVerdict, { ok: false }>): Response {
  return new Response(v.rule.message, {
    status: 429,
    headers: { ...limitHeaders(v), "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** 400（形が違う・長すぎる）と 413（本文が大きすぎる） */
export function badRequestJson(err: BadInput): Response {
  return Response.json({ error: err.message }, { status: err.status, headers: { "Cache-Control": "no-store" } });
}

export function badRequestText(err: BadInput): Response {
  return new Response(err.message, {
    status: err.status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
