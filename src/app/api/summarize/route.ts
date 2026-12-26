import Anthropic from "@anthropic-ai/sdk";
import { formatCompare, formatMonth, formatPercent, formatShare, formatYen } from "@/lib/aggregate";
import { BadInput, parseSummarizeBody, readJsonBody, type SummarizeInput } from "@/lib/api-input";
import { hangUpSignal } from "@/lib/hang-up";
import { LIMITS } from "@/lib/limits";
import { badRequestJson, checkRateLimit, rateLimitJsonResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MODEL_ID = process.env.SUMMARIZE_MODEL ?? "claude-haiku-4-5";

/** 画面が受け取る形。template＝数字から作った定型文（off＝鍵が無い・failed＝AI の呼び出しに失敗） */
export type SummarizeResult =
  | { summary: string; source: "ai" }
  | { summary: string; source: "template"; reason: "off" | "failed" };

function buildTemplateSummary(b: SummarizeInput): string {
  const top = b.topProducts[0]?.productName ?? "—";
  const topChannel = b.channels[0]?.channel ?? "—";
  const mom = b.prevMonth.hasPrevious ? `前月比${formatPercent(b.prevMonth.deltaRate)}` : "前月のデータなし";
  const yoy = b.prevYear.hasPrevious ? `前年同月比${formatPercent(b.prevYear.deltaRate)}` : "前年同月のデータなし";
  return [
    `${formatMonth(b.month)}の売上は${formatYen(b.total)}（${mom}・${yoy}）でした。`,
    `主力チャネルは${topChannel}、TOP商品は「${top}」です。`,
  ].join(" ");
}

export async function POST(req: Request) {
  // 1) 形と長さの検査（AI を呼ぶ前＝無料で弾く。回数もまだ消費させない）
  let body: SummarizeInput;
  try {
    body = parseSummarizeBody(await readJsonBody(req));
  } catch (e) {
    if (e instanceof BadInput) return badRequestJson(e);
    throw e;
  }

  // 2) 回数制限（IP/分・IP/日・デモ全体/日）＝定数は src/lib/limits.ts
  const verdict = await checkRateLimit(req);
  if (!verdict.ok) return rateLimitJsonResponse(verdict);

  const template = (reason: "off" | "failed") =>
    Response.json({ summary: buildTemplateSummary(body), source: "template", reason } satisfies SummarizeResult);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return template("off");

  const userPrompt = [
    `小売EC事業者の月次売上データです。経営者向けに3〜4文の日本語で要約してください。`,
    ``,
    `対象月: ${body.month}`,
    `売上合計: ${formatYen(body.total)}`,
    `前月比: ${formatCompare(body.prevMonth, "前月")}`,
    `前年同月比: ${formatCompare(body.prevYear, "前年同月")}`,
    ``,
    `チャネル別売上:`,
    ...body.channels.map(
      (c) =>
        `- ${c.channel}: ${formatYen(c.revenue)}（シェア${formatShare(c.share)}）`,
    ),
    ``,
    `商品別売上TOP10:`,
    ...body.topProducts.map(
      (p, i) =>
        `${i + 1}. ${p.productName}（${p.category}）: ${formatYen(p.revenue)} / 数量${p.quantity}`,
    ),
    ``,
    `要件:`,
    `- 「今月の傾向」「伸びた要素 or 注意点」「経営判断のヒント」の3観点で1段落にまとめる`,
    `- 数字は本文中の値だけを使い、推測値は出さない`,
    `- 余計な見出しや箇条書きは入れず、3〜4文の散文で書く`,
    `- 「**」「#」などの記号の飾りは使わない`,
    `- 「〜と思われます」「〜のようです」のような曖昧な語尾は避ける`,
  ].join("\n");

  try {
    const response = await new Anthropic({ apiKey, maxRetries: 0 }).messages.create(
      { model: MODEL_ID, max_tokens: 600, messages: [{ role: "user", content: userPrompt }] },
      { signal: AbortSignal.any([hangUpSignal(req), AbortSignal.timeout(LIMITS.AI_WAIT_MS)]) }, // 相手が切ったら・AI が黙ったままなら止める
    );
    const textBlock = response.content.find((b) => b.type === "text");
    const summary = textBlock?.type === "text" ? textBlock.text.trim() : "";
    if (!summary) throw new Error("AI の返事が空");
    const cut = response.stop_reason === "max_tokens" ? "（長くなったので、ここで切れています）" : "";
    return Response.json({ summary: summary + cut, source: "ai" } satisfies SummarizeResult);
  } catch (e) {
    // 中身はサーバーのログだけに残す（画面には定型文と、作れなかった事を出す）
    console.error("AI要約の失敗", e);
    return template("failed");
  }
}
