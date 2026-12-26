import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * 相手が途中で切った事を知らせる合図。AI の呼び出しに渡して、利用料を守る。
 * Workers では、route に届く req.signal も返事の cancel も動かなかった（2026-12-25 workerd で確認）
 * ＝入口の worker.ts が作った合図を使う。
 */
export function hangUpSignal(req: Request): AbortSignal {
  if (globalThis.navigator?.userAgent !== "Cloudflare-Workers") return req.signal;
  return (getCloudflareContext().ctx as { hangUp?: AbortSignal }).hangUp ?? req.signal;
}
