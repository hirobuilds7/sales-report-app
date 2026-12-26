// 画面の通しの確認（playwright）＝CSV の入れ方3つ・飛ばした行の知らせ・月の切替・長い会話・保存できない時
//   ほかに、見本を開く前の確認・商品の束ね方・チャネルが多い円グラフ・変換中の Enter・送れなかった文が残る事
//   使い方: npm run build && npm start -- -p 3100 を立ててから  BASE_URL=http://localhost:3100 npm run e2e
//   AI の口（/api/*）はブラウザの中で偽物に差し替える＝鍵も外への通信も要らない
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
let failures = 0;
const check = (ok, label, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "NG  "}${label}${detail ? `  ${detail}` : ""}`);
};
const HEAD = "日付,チャネル,SKU,商品名,カテゴリ,数量,単価,売上\n";
const csv = (name, body, head = HEAD) => ({ name, mimeType: "text/csv", buffer: Buffer.from(head + body) });
const amazon = csv("amazon.csv", '2026/7/1,Amazon,A,紅茶,食品,1,"1,000","¥1,000"\n');
const rakuten = csv("rakuten.csv", "2026-07-02,楽天,A,紅茶,食品,1,3000,3000\n");

const browser = await chromium.launch({ args: ["--disable-gpu"], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) });
async function open(width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(BASE);
  return page;
}
const pick = (page, ...files) => page.locator('input[type="file"]').setInputFiles(files);
const main = (page) => page.locator("main").innerText();
async function total(page) {
  await page.waitForURL(/\/dashboard/);
  return (await main(page)).match(/期間内 総売上\s+(\S+)/)?.[1];
}
const home = async (page) => {
  await page.getByRole("link", { name: /売上レポート/ }).click();
  await page.waitForURL(`${BASE}/`);
};
const button = (page, name) => page.getByRole("button", { name });
/** 1つの場面が途中で止まっても、残りの場面は回す */
async function scene(label, run, width) {
  const page = await open(width);
  try {
    await run(page);
  } catch (e) {
    check(false, `${label}：途中で止まった`, String(e.message).split("\n")[0]);
  }
  await page.context().close();
}

await scene("CSV の入れ方", async (page) => {
  await pick(page, amazon, rakuten);
  check((await total(page)) === "¥4,000", "同時に2つ入れると合算する", await total(page));
  await home(page);
  await pick(page, amazon);
  await button(page, "入れ替える").waitFor();
  check((await main(page)).includes("二重には足しません"), "同じファイルをもう一度入れると、二重に足さない事を伝える");
  check(!(await button(page, "足して合算する").isVisible()), "  足すボタンは出さない");
  await button(page, "入れ替える").click();
  check((await total(page)) === "¥1,000", "入れ替えると、入れた物だけになる", await total(page));
  await home(page);
  await pick(page, rakuten);
  await button(page, "足して合算する").click();
  check((await total(page)) === "¥4,000", "順に足しても合算する", await total(page));
  await page.reload();
  check((await total(page)) === "¥4,000", "読み直しても残っている", await total(page));
});

await scene("落として入れる", async (page) => {
  const drop = await page.evaluateHandle((files) => {
    const d = new DataTransfer();
    for (const f of files) d.items.add(new File([f.text], f.name, { type: "text/csv" }));
    return d;
  }, [amazon, rakuten].map((f) => ({ name: f.name, text: f.buffer.toString() })));
  await page.locator("label", { hasText: "CSVをドロップ" }).dispatchEvent("drop", { dataTransfer: drop });
  check((await total(page)) === "¥4,000", "2つ同時に落としても合算する", await total(page));
});

await scene("飛ばした行", async (page) => {
  await pick(page, csv("a.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000\n7/2,Amazon,A,紅茶,食品,1,500,500\n合計,1500\n"));
  const text = (await total(page)) && (await main(page));
  check(/2行を読み飛ばしました（集計に入っていません）/.test(text), "何行飛ばしたかが出る");
  check(text.includes("3行目：日付が読めません「7/2」") && text.includes("4行目：日付が読めません「合計」"), "何行目・なぜが出る");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(over <= 0, "スマホ幅で横にはみ出さない", `${over}px`);
}, 390);

await scene("読めないファイル", async (page) => {
  await pick(page, amazon, csv("bad.csv", "1,2\n", "a,b\n"));
  await page.getByText("bad.csv：").waitFor();
  check((await main(page)).includes("まだ何も読み込んでいません"), "1つでも読めないと、入れずに訳を出す");
  check(page.url() === `${BASE}/`, "  画面は移らない");
});

await scene("保存できない大きさ", async (page) => {
  await pick(page, amazon);
  await total(page);
  await home(page);
  await pick(page, csv("big.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000\n".repeat(50_000)));
  await button(page, "入れ替える").click();
  check((await total(page)) === "¥50,000,000", "大きい CSV も集計はできる", await total(page));
  check((await main(page)).includes("保存できませんでした"), "保存できなかった事を伝える");
  await page.reload();
  await page.getByText(/読み込まれていません/).first().waitFor();
  check(!(await main(page)).includes("amazon.csv"), "読み直した時に、前の CSV に戻らない");
});

await scene("要約と月の切替", async (page) => {
  const waiting = {};
  await page.route("**/api/summarize", (route) => (waiting[route.request().postDataJSON().month] = route));
  const reply = async (month) => waiting[month].fulfill({ json: { summary: `${month} の要約`, source: "ai" } });
  await button(page, /サンプルデータで開く/).click();
  await total(page);
  await page.getByRole("link", { name: "月次レポートを見る" }).click();
  await button(page, "AIで要約を生成").click();
  await page.waitForTimeout(300);
  await page.locator("select").selectOption("2024-09");
  await reply("2026-06");
  await page.waitForTimeout(500);
  check(!(await main(page)).includes("2026-06 の要約"), "待っている間に替えた月に、前の月の要約は出ない");
  const file = page.waitForEvent("download");
  await button(page, "テキストで保存").click();
  const text = await (await (await file).createReadStream()).toArray().then((x) => Buffer.concat(x).toString());
  check(text.includes("2024年9月 売上レポート") && !text.includes("の要約"), "保存するファイルにも入らない");
  await page.locator("select").selectOption("2026-06");
  check((await main(page)).includes("2026-06 の要約"), "頼んだ月に戻ると出る");
});

await scene("長い会話", async (page) => {
  const sent = [];
  await page.route("**/api/chat", (route) => {
    const { messages } = route.request().postDataJSON();
    sent.push(messages);
    // 本物の API と同じ上限
    return messages.length > 20 ? route.fulfill({ status: 400, body: "会話が長くなりすぎました" }) : route.fulfill({ body: `返事${sent.length}` });
  });
  await pick(page, amazon);
  await total(page);
  await button(page, "AIに相談する").click();
  for (let i = 1; i <= 13; i++) {
    await page.getByPlaceholder(/売上について/).fill(`質問${i}`);
    await page.keyboard.press("Enter");
    await page.getByText(`返事${i}`, { exact: true }).waitFor();
  }
  check(sent.length === 13 && sent.at(-1).length === 19, "13問続けても返事が来る", `最後に送った件数=${sent.at(-1).length}`);
  await button(page, "データを破棄").click();
  await button(page, "やめる").click();
  check((await total(page)) === "¥1,000", "自分のCSVを破棄する前に聞き、やめると残る", await total(page));
  await button(page, "データを破棄").click();
  await button(page, "消す").click();
  await button(page, "サンプルデータで開く").click();
  await total(page);
  await button(page, "AIに相談する").click();
  check(!(await page.getByText("返事1", { exact: true }).isVisible()), "データを替えると、前の会話は残らない");
});

await scene("途中で切れた返事", async (page) => {
  await page.route("**/api/chat", (route) => route.fulfill({ body: "前半\n\n（ここで返事が途切れました。もう一度お送りください。）" }));
  await pick(page, amazon);
  await total(page);
  await button(page, "AIに相談する").click();
  await page.getByPlaceholder(/売上について/).fill("質問");
  await page.keyboard.press("Enter");
  await page.getByText("ここで返事が途切れました").waitFor();
  check((await page.getByPlaceholder(/売上について/).inputValue()) === "質問", "書いた文が欄に戻る");
});

await scene("返事を止める", async (page) => {
  let asked = 0;
  await page.route("**/api/chat", () => void asked++); // 返事をしない
  await pick(page, amazon);
  await total(page);
  await button(page, "AIに相談する").click();
  await page.getByPlaceholder(/売上について/).fill("質問");
  await page.keyboard.press("Enter");
  await button(page, "返事を止める").click();
  await page.getByText("返事を止めました。").waitFor();
  check((await page.getByPlaceholder(/売上について/).inputValue()) === "質問" && (await button(page, "送信").isEnabled()), "止めると、書いた文が欄に戻って、もう一度送れる");
  await page.waitForTimeout(300);
  check(asked === 1, "  止めた手で、同じ質問を送り直さない", `送った回数=${asked}`);
});

await scene("見本のCSVと、保存するファイルの知らせ", async (page) => {
  const got = page.waitForEvent("download");
  await page.getByRole("link", { name: /見本のCSV/ }).click();
  const mihon = await (await (await got).createReadStream()).toArray().then((x) => Buffer.concat(x));
  await pick(page, { name: "mihon.csv", mimeType: "text/csv", buffer: mihon });
  check((await total(page)) === "¥27,100", "落とした見本のCSVが、そのまま読める", await total(page));
  check((await page.locator(".recharts-area").count()) === 1, "2か月分なら、推移のグラフが出る");
  check(/Amazon\s+56\.5%/.test(await main(page)), "円グラフの凡例に割合が出る");
  await home(page);
  await pick(page, csv("a.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000,キャンセル\n2026-07-31,Amazon,,合計,,,,1000,\n", HEAD.trim() + ",ステータス\n"));
  await button(page, "入れ替える").click();
  check((await total(page)) === "¥1,000", "日付の入った合計の行は足さない", await total(page));
  check(/2026年7月\s+¥1,000\s+2か月分以上のデータがあると/.test(await main(page)), "1か月分だけの時は、点の絵ではなく額を字で出す");
  await page.getByRole("link", { name: "月次レポートを見る" }).click();
  await page.waitForURL(/\/report/);
  const file = page.waitForEvent("download");
  await button(page, "テキストで保存").click();
  const text = await (await (await file).createReadStream()).toArray().then((x) => Buffer.concat(x).toString());
  const screen = await main(page);
  check(["3行目：合計の行です「合計」", "2行目は、取り消しか返品の印が付いています"].every((s) => text.includes(s) && screen.includes(s)), "画面の知らせが、保存するファイルにも入る");
  check(!/\*\*|\| ---|^#/m.test(text), "  記号の飾りは無い");
});

await scene("売上の無い日と月", async (page) => {
  await pick(page, csv("tobi.csv", "2026-01-01,Amazon,A,紅茶,食品,1,1000,1000\n2026-06-01,ａｍａｚｏｎ,A,紅茶,食品,1,1000,1000\n2026-06-28,Amazon,A,紅茶,食品,1,1000,1000\n"));
  await total(page);
  const ticks = () => page.locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label").allTextContents();
  await page.locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label").first().waitFor();
  const months = await ticks();
  check(months.some((t) => /2026年[2-5]月/.test(t)), "月別の横軸に、売上の無い月も並ぶ", months.join(" "));
  await page.getByRole("link", { name: /月次レポートを見る/ }).click();
  await page.waitForURL(/\/report/);
  await page.locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label").first().waitFor();
  const days = await ticks();
  check(days.some((t) => /^(0[3-9]|1\d|2[0-7])日$/.test(t)), "日別の横軸に、売上の無い日も並ぶ", days.join(" "));
  const channels = await page.locator("section", { hasText: "チャネル別売上" }).locator("tbody tr").allInnerTexts();
  check(channels.length === 1 && channels[0].includes("¥2,000"), "書き方の違う同じチャネルは1つに束ねる", channels.join(" / "));
});

await scene("自分のCSVがある時の見本", async (page) => {
  await pick(page, amazon);
  await total(page);
  await home(page);
  await button(page, /サンプルデータで開く/).click();
  await button(page, "やめる").click();
  check((await main(page)).includes("いま amazon.csv が入っています"), "見本を開く前に聞き、やめると自分のCSVが残る");
  await button(page, /サンプルデータで開く/).click();
  await button(page, "サンプルに入れ替える").click();
  check((await total(page)) === "¥45,462,492", "入れ替えると決めた時だけ、見本になる", await total(page));
});

await scene("商品の束ね方", async (page) => {
  const five = "日付,チャネル,商品名,数量,単価\n";
  await pick(page, csv("nosku.csv", "2026/7/1,Amazon,紅茶,1,1000\n2026/7/2,楽天,紅茶,1,1000\n2026/7/3,楽天,豆,1,1500\n", five));
  await total(page);
  check(/1\s+紅茶\s+未分類\s+2\s+¥2,000\s+2\s+豆/.test(await main(page)), "SKU の列が無くても、同じ商品は1つに束ねる");
  await home(page);
  await pick(page, csv("a.csv", "2026/7/1,Amazon,1001,紅茶,食品,1,1000,1000\n"), csv("r.csv", "2026/7/2,楽天,1001,Tシャツ,アパレル,1,5000,5000\n"));
  await button(page, "入れ替える").click();
  await total(page);
  const text = await main(page);
  check(text.includes("商品コードが同じで、名前が違う商品が1組あります") && /Tシャツ\s+1001/.test(text) && /紅茶\s+1001/.test(text), "コードが重なる別の商品は分けて数え、知らせる");
});

for (const width of [1280, 390]) {
  await scene("チャネルが多い円グラフ", async (page) => {
    const long = (i) => `オンライン店舗の長い名前その${i + 1}`;
    await pick(page, csv("many.csv", Array.from({ length: 31 }, (_, i) => `2026/7/1,${long(i)},A,紅茶,食品,1,1,${(31 - i) * 1000}\n`).join("")));
    await total(page);
    await page.waitForTimeout(2000);
    const at = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const pie = document.querySelector(".recharts-pie");
      return { pieTop: box(pie).top, pieBottom: box(pie).bottom, chartTop: box(pie.closest("svg")).top, legendTop: box(document.querySelector("main ul:has(svg)")).top, over: document.documentElement.scrollWidth - innerWidth };
    });
    check(at.pieTop >= at.chartTop && at.legendTop >= at.pieBottom && at.over <= 0, `幅${width}：31チャネルでも、円が切れず、凡例が重ならん`);
    check((await main(page)).includes("その他（26チャネル）"), "  上位5と「その他」にまとめる");
  }, width);
}

await scene("10品ちょうど・別のタブ", async (page) => {
  await pick(page, csv("ten.csv", Array.from({ length: 10 }, (_, i) => `2026/${6 + (i % 2)}/1,Amazon,S${i},商品${i},食品,1,100,900000000${i}\n`).join("")));
  await total(page);
  await page.waitForTimeout(2000);
  check(/取扱SKU数\s+10\s/.test(await main(page)), "10品なら「10」と出す", (await main(page)).match(/取扱SKU数\s+\S+/)?.[0]);
  const cut = await page.locator(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-label, .recharts-yAxis .recharts-cartesian-axis-tick").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().left < e.closest("svg").getBoundingClientRect().left).map((e) => e.textContent));
  check(cut.length === 0, "900億円でも、縦の目盛りが切れない", cut.join());
  const other = await page.context().newPage();
  await other.goto(page.url());
  await button(other, "データを破棄").click();
  await button(other, "消す").click();
  await page.getByText("¥900").first().waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  check(!(await main(page)).includes("取扱SKU数"), "別のタブで消したデータは、こちらのタブでも消える");
  await other.close();
});

await scene("売上の列の見出し", async (page) => {
  const head = (name) => `日付,チャネル,商品名,数量,単価,${name}\n`;
  await pick(page, csv("uriagedaka.csv", "2026/7/1,Amazon,紅茶,10,1000,8000\n2026/7/2,Amazon,紅茶,10,1000,9000\n", head("売上高")));
  check((await total(page)) === "¥17,000", "「売上高」の列の額を使う", await total(page));
  await home(page);
  await pick(page, csv("nashi.csv", "2026/7/1,Amazon,紅茶,10,1000,8000\n", head("お支払い")));
  await button(page, "入れ替える").click();
  await total(page);
  check((await main(page)).includes("数量×単価で計算しました。使っていない列は「お支払い」です。"), "売上の列が無い時は、計算の仕方と使わない列を画面に出す");
  await page.reload();
  await page.getByText("数量×単価で計算しました").waitFor();
  check(true, "  読み直しても残る");
});

for (const width of [390, 1024, 1280]) {
  await scene("切れ目の無い長い名前", async (page) => {
    await pick(page, csv("long.csv", `2026/7/1,${"A".repeat(80)},${"B".repeat(80)},食品,1,1000,1000\n`, "日付,チャネル,商品名,カテゴリ,数量,単価,売上\n"));
    await total(page);
    await page.waitForTimeout(1500);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(over <= 0, `幅${width}：80字のチャネル名でも横にはみ出さん`, `${over}px`);
  }, width);
}

await scene("原価の列で桁が割れた行・期間の重なるファイル", async (page) => {
  const cost = "日付,チャネル,商品名,数量,単価,原価,売上,備考,担当,メモ\n";
  await pick(page, csv("genka.csv", "2026/7/1,Amazon,紅茶,3,1,980,4,158,5,940,,,\n2026/7/2,Amazon,紅茶,1,900,500,900,,,\n", cost));
  check((await total(page)) === "¥900", "割れた行は入れず、囲んだ行だけを数える", await total(page));
  check((await main(page)).includes("1行を読み飛ばしました"), "飛ばした行を知らせる");
  await home(page);
  const head = "日付,チャネル,商品名,数量,単価,売上\n";
  const day = (d, v) => `2026/7/${d},Amazon,紅茶,1,${v},${v}\n`;
  await pick(page, csv("july.csv", day(1, 1000), head), csv("july2.csv", day(1, 1000) + day(2, 500), head));
  await button(page, "入れ替える").click();
  await page.getByText("july.csvとjuly2.csvに、同じ行が1行あります").waitFor();
  check((await total(page)) === "¥2,500", "重なりを知らせて、額は変えない", await total(page));
});

await scene("相談の入力欄", async (page) => {
  let sent = 0;
  await page.route("**/api/chat", (route) => (sent++, route.fulfill({ status: 429, body: "1分ほど待ってください" })));
  await pick(page, amazon);
  await total(page);
  await button(page, "AIに相談する").click();
  const box = page.getByPlaceholder(/売上について/);
  await box.fill("来月");
  await box.evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, isComposing: true, bubbles: true, cancelable: true })));
  await page.waitForTimeout(300);
  check(sent === 0 && (await box.inputValue()) === "来月", "日本語の変換中の Enter では送らない");
  await box.fill("あ".repeat(2001));
  await page.keyboard.press("Enter");
  await page.getByText("2,001文字あります").waitFor();
  check(sent === 0 && (await box.inputValue()).length === 2001, "長すぎる質問は送らず、書いた文が残る");
  await box.fill("伸びた商品は？");
  await page.keyboard.press("Enter");
  await page.getByText("1分ほど待ってください").waitFor();
  check(sent === 1 && (await box.inputValue()) === "伸びた商品は？", "送れなかった時は、書いた文が欄に戻る");
});

await browser.close();
console.log(failures === 0 ? "\nALL OK" : `\nFAILED: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
