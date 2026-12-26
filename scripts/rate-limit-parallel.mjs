// 回数制限を、並べて撃って確かめる（1分10件の枠）。偽物の AI も立てるので、鍵も外への通信も要らない
//   使い方（Workers と同じ中身の workerd で）:
//     npm run cf:build
//     npx wrangler dev --local --port 8787 --var ANTHROPIC_API_KEY:dummy --var ANTHROPIC_BASE_URL:http://127.0.0.1:4599
//     BASE_URL=http://127.0.0.1:8787 npm run test:parallel
//   鍵（偽物でよい）を入れて回す事＝鍵なしは1本がすぐ返って重ならないので、守れていなくても通ってしまう
import http from "node:http";
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const body = readFileSync(new URL("./sample-summarize-body.json", import.meta.url), "utf8");
let calls = 0;
const ai = http.createServer((req, res) => {
  calls++;
  req.resume().on("end", () =>
    setTimeout(() => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "fake", stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "偽物の要約" }] }));
    }, 300),
  );
});
await new Promise((ready) => ai.listen(Number(process.env.AI_PORT ?? 4599), "127.0.0.1", ready));

const post = async (ip) => {
  const res = await fetch(`${BASE}/api/summarize`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body });
  return { status: res.status, scope: res.headers.get("x-ratelimit-scope"), text: await res.text() };
};
let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "NG  "}${label}`);
};

const net = `10.${Date.now() % 250}.${Math.floor(Date.now() / 250) % 250}`; // 前に回した分の数を引きずらないように
const first = await post(`${net}.1`);
check(first.text.includes("偽物の要約"), `偽物の AI につながっている（${first.status} ${first.text.slice(0, 60)}）`);
const left = 60_000 - (Date.now() % 60_000);
if (left < 25_000) await new Promise((r) => setTimeout(r, left + 300)); // 1分の枠をまたがないように
for (const n of [20, 60, 150]) {
  const ip = `${net}.${n}`;
  const before = calls;
  const results = await Promise.all(Array.from({ length: n }, () => post(ip)));
  const count = (s) => results.filter((r) => r.status === s).length;
  const next = await post(ip);
  check(count(200) === 10 && count(429) === n - 10 && calls - before === 10 && next.status === 429, `同じ IP から ${n} 本を同時に → 200=${count(200)} 429=${count(429)} AI=${calls - before} 次の1本=${next.status}`);
}
let passed = 0;
for (let wave = 0; wave < 4; wave++) {
  const flood = await Promise.all(Array.from({ length: 100 }, (_, i) => post(`${net}.${200 + (i % 50)}`)));
  passed += flood.filter((r) => r.status === 200).length;
}
// 立ち上げてから1回目なら、ちょうど 300（前に回した分が残っていると、その分だけ少ない）
check(calls <= 300, `IP を50個に散らして 100 本ずつ4回 → 通った=${passed} AI の合計=${calls}（全体の上限 300 まで）`);
ai.close();
process.exit(failures === 0 ? 0 : 1);
