// 相手が途中で切ったら、AI の呼び出しも止まるか・AI が黙ったままなら30秒で止めるかを確かめる。偽物の AI も立てるので、鍵も外への通信も要らない
//   使い方（Workers と同じ中身の workerd で。route を直に呼ぶ単体の試験では、入口の worker.ts を通らないので分からない）:
//     npm run cf:build
//     npx wrangler dev --local --port 8787 --var ANTHROPIC_API_KEY:dummy --var ANTHROPIC_BASE_URL:http://127.0.0.1:4599
//     BASE_URL=http://127.0.0.1:8787 npm run test:hangup
//   要約（/api/summarize）は返事を溜めてから返すので、ここでは試せない＝手元の workerd は、返事が始まる前に切った事を知らせない（本番の request.signal には届く作り）
import http from "node:http";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const PARTS = 24;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let call = null;
const ai = http.createServer((req, res) => {
  const mine = (call = { sent: 0, closedEarly: false, done: false });
  let asked = "";
  req.on("data", (d) => (asked += d)).on("end", async () => {
    res.on("close", () => (mine.closedEarly = !mine.done));
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (asked.includes("黙って")) return res.flushHeaders(); // つながったまま、何も返さない
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", { message: { id: "m", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    for (; mine.sent < PARTS && !mine.closedEarly; mine.sent++) {
      send("content_block_delta", { index: 0, delta: { type: "text_delta", text: `その${mine.sent + 1}。` } });
      await sleep(250);
    }
    if (mine.closedEarly) return;
    send("content_block_stop", { index: 0 });
    send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 9 } });
    send("message_stop", {});
    mine.done = true;
    res.end();
  });
});
await new Promise((ready) => ai.listen(Number(process.env.AI_PORT ?? 4599), "127.0.0.1", ready));

let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "NG  "}${label}`);
};
const context = { sourceName: "a.csv", rowCount: 1, months: [{ month: "2026-07", revenue: 1 }], channels: [], topProducts: [] };
const ask = (signal, path = "/api/chat", content = "質問") =>
  fetch(BASE + path, {
    method: "POST",
    signal,
    // 圧縮を頼むと、手元の workerd は返事を溜めてから返す＝途中で切れない
    headers: { "content-type": "application/json", "accept-encoding": "identity", "cf-connecting-ip": `10.9.${Date.now() % 250}.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ messages: [{ role: "user", content }], context }),
  });

const first = await ask();
const whole = await first.text();
if (first.status !== 200) {
  console.log(`NG  最初の返事が ${first.status}：${whole.slice(0, 200)}（429 なら、test:parallel が回数を使い切っている＝.wrangler/state を分けて立て直す）`);
  process.exit(1);
}
check(whole.includes(`その${PARTS}。`) && call.done, `最後まで読めば、最後まで届く（${call.sent}片）`);
for (const path of ["/api/chat", "/api/chat", "/api/chat/"]) {
  const cut = new AbortController();
  const reader = (await ask(cut.signal, path)).body.getReader();
  await reader.read();
  cut.abort();
  await reader.read().catch(() => {});
  await sleep(3000);
  check(call.closedEarly && call.sent < PARTS / 2, `${path}：途中で切ると AI の側も切れる（届けたのは ${call.sent}/${PARTS}片）`);
}
const from = Date.now();
const quiet = await ask(undefined, "/api/chat", "黙って");
const said = await quiet.text();
const waited = Math.round((Date.now() - from) / 1000);
await sleep(500);
check(quiet.status === 502 && said.includes("返事をもらえませんでした") && waited >= 29 && waited <= 34 && call.closedEarly, `AI が黙ったままなら、${waited}秒で止めて日本語の一言を返す（${quiet.status}）`);
ai.close();
process.exit(failures === 0 ? 0 : 1);
