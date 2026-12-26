/**
 * Cloudflare Workers の入口＝OpenNext が作る worker に、回数を数える Durable Object を足して出す
 * （https://opennext.js.org/cloudflare/howtos/custom-worker の形）
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore .open-next/ は cf:build が作る（型の確認の時には無いことがある）
import handler from "./.open-next/worker.js";

export { RateLimiter } from "./src/lib/rate-limiter-do";
/** AI を呼ぶ口。相手が切ったら AI も止める */
const AI_PATHS = ["/api/chat", "/api/summarize"];

const worker = {
  async fetch(request: Request, env: unknown, ctx: object): Promise<Response> {
    if (!AI_PATHS.includes(new URL(request.url).pathname.replace(/\/+$/, ""))) return handler.fetch(request, env, ctx);
    // 相手が途中で切ると、返事の本文が cancel される。OpenNext は cancel を中へ伝えない（最後まで AI が動く）ので、
    // ここで受けて合図に変える（使う所＝src/lib/hang-up.ts・確かめ方＝npm run test:hangup）
    const gone = new AbortController();
    Object.assign(ctx, { hangUp: AbortSignal.any([request.signal, gone.signal]) });
    const res: Response = await handler.fetch(request, env, ctx);
    const reader = res.body?.getReader();
    if (!reader) return res;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { value, done } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: () => gone.abort(),
    });
    return new Response(body, res);
  },
};
export default worker;
