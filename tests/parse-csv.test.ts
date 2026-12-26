// CSV の取り込み（2026-12-24 High-1・High-2・Medium-4・Low）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aggregateByDay, compareTotals, filterByMonth, listMonths } from "@/lib/aggregate";
import { decodeCsv, parseDate, parseNumber, parseSalesCsv } from "@/lib/parse-csv";

const HEAD = "日付,チャネル,SKU,商品名,カテゴリ,数量,単価,売上\n";
const read = (body: string, head = HEAD) => {
  const r = parseSalesCsv(head + body);
  if (!r.ok) throw new Error(r.error);
  return { ...r, total: r.rows.reduce((s, x) => s + x.revenue, 0) };
};
const row = (price: string, revenue: string, qty = "1", date = "2026-07-01") => `${date},Amazon,A,紅茶,食品,${qty},${price},${revenue}\n`;

describe("同梱の見本", () => {
  it("行数・総額・月の額が変わらない（値は Python の csv で別に数えた物）", () => {
    const { rows, skipped, total } = read(readFileSync("public/sample-sales.csv", "utf8"), "");
    expect([rows.length, skipped.length, total]).toEqual([10_114, 0, 45_462_492]);
    const june = compareTotals(rows, "2026-06");
    expect([filterByMonth(rows, "2026-06").length, june.total, june.vsPrevMonth.previous, june.vsPrevYear.previous]).toEqual([
      393, 1_753_943, 2_141_450, 1_613_782,
    ]);
    expect(listMonths(rows)).toHaveLength(24);
  });
});

describe("金額（High-1）", () => {
  it.each([
    ["桁区切り", row('"1,000"', '"1,000"') + row("500", "500"), 1500],
    ["値引き後の売上", row("1000", '"1,800"', "2"), 1800],
    ["返品のマイナス", row("1000", "1000") + row("1000", "-1000"), 0],
    ["売上0円", row("1000", "0"), 0],
    ["売上が空なら 数量×単価", row('"1,200"', "", "3"), 3600],
    ["単価も数量も空で売上だけ（値引きの行）", row("", "-500", ""), -500],
  ])("%s", (_, body, total) => {
    const r = read(body);
    expect([r.total, r.skipped]).toEqual([total, []]);
  });
  it("売上の列が無ければ 数量×単価", () => {
    expect(read("2026-07-01,Amazon,紅茶,2,980\n", "日付,チャネル,商品名,数量,単価\n").total).toBe(1960);
  });
  it.each([
    ["1,234,567", 1234567], ["¥1,000", 1000], ["￥１，０００", 1000], ["\\1,000", 1000], ["1,000円", 1000], [" 1 000 ", 1000],
    ["-1,000", -1000], ["－１０００", -1000], ["−1000", -1000], ["¥-1,000", -1000], ["-¥1,000", -1000], ["▲1,000", -1000], ["△500", -500], ["(1,000)", -1000],
    ["0", 0], ["1980.50", 1980.5],
  ])("数「%s」を読む", (raw, n) => expect(parseNumber(raw)).toBe(n));
  it.each(["", "-", "abc", "1,23", "12,34,567", "1.000.000", "1000ドル", "2個", "-(100)", "(100", "1e3", "NaN", "Infinity", "0x10", "000", "012", "0,123"])(
    "数「%s」は当て推量しない", (raw) => expect(parseNumber(raw)).toBeNull());
});

describe("日付（High-2）", () => {
  it.each([
    ["2026/7/1", "2026-07-01"], ["2026/07/01", "2026-07-01"], ["2026-07-01", "2026-07-01"], ["2026-7-1", "2026-07-01"], ["2026.7.1", "2026-07-01"],
    ["2026年7月1日", "2026-07-01"], ["２０２６年７月１日", "2026-07-01"], ["2026/7/1(水)", "2026-07-01"], ["2026年7月1日（水） 10:15", "2026-07-01"],
    ["2026-07-01 10:15:20", "2026-07-01"], ["2026/7/1 9:05", "2026-07-01"], ["2026年7月1日 10時15分20秒", "2026-07-01"], ["2026-07-01T23:59:59.999", "2026-07-01"],
    ["2026/07/01 23:15:20 JST", "2026-07-01"], ["2026-07-01T23:15:20+09:00", "2026-07-01"], ["2026-07-01 00:30:00 +0900", "2026-07-01"],
    ["2026-06-30T20:00:00Z", "2026-07-01"], ["2026-06-30T14:59:59+00:00", "2026-06-30"], ["2026-06-30 08:00:00 -0700", "2026-07-01"],
    ["2024-02-29", "2024-02-29"], ["2026-07-01 24:00", "2026-07-01"], ["2026-12-31T15:00:00Z", "2027-01-01"],
  ])("「%s」→ %s", (raw, date) => expect(parseDate(raw)).toBe(date));
  it.each(["合計", "", "7/1", "7/1/2026", "26/7/1", "2026/7", "2026/13/1", "2026/2/30", "2026-02-29", "2026/7/32", "46204", "20260701", "R8.7.1", "2026-7/1", "2026-07-011", "2026/7/1x", "Jul 1, 2026", "0001-01-01", "0026/7/1", "1899-12-31", "2026-07-01 25:99", "2026-07-01 10:60", "2026-07-01 24:01"])(
    "「%s」は当て推量しない", (raw) => expect(parseDate(raw)).toBeNull());
  it("違う書き方の日付でも、月と日にまとまる", () => {
    const { rows } = read(row("1000", "1000", "1", "2026/6/30") + row("1000", "1500", "1", "2026-07-01 10:15:20") + row("1000", "500", "1", "2026年7月1日"));
    expect(aggregateByDay(rows)).toEqual([{ date: "2026-06-30", revenue: 1000 }, { date: "2026-07-01", revenue: 2000 }]);
    expect(compareTotals(rows, "2026-07").vsPrevMonth).toMatchObject({ current: 2000, previous: 1000, deltaRate: 1 });
  });
});

it("時差を直すと 9999年を越える日付は読まない", () => {
  expect(parseDate("9999-12-31T23:00:00Z")).toBeNull();
  expect(parseDate("9999-12-31T23:00:00")).toBe("9999-12-31");
});

describe("飛ばした行（何行目・なぜ）", () => {
  it("Excel の行番号と理由を返す", () => {
    const r = read(
      row("1000", "1000") + "\n" + row("abc", "1000") + row("1000", "千円") + row("1000", "1000", "1", "7/1") + "2026-07-01,,A,紅茶,食品,1,1,1\n2026-07-01,Amazon,A,,食品,1,1,1\n" +
        row("1000", "", "") + ",,,,,,,1000\n合計,1000\n",
    );
    expect(r.total).toBe(1000);
    expect(r.skipped).toEqual([
      { line: 4, reason: "単価が読めません「abc」" },
      { line: 5, reason: "売上が読めません「千円」" },
      { line: 6, reason: "日付が読めません「7/1」" },
      { line: 7, reason: "チャネルが空です" },
      { line: 8, reason: "商品名が空です" },
      { line: 9, reason: "売上も、数量と単価の組も書かれていません" },
      { line: 10, reason: "日付が空です" },
      { line: 11, reason: "日付が読めません「合計」" },
    ]);
  });
  it("囲んでいない桁区切りで列がずれた行は、違う額で入れない", () => {
    const r = read(row("1,000", "1,000") + row("500", "500"));
    expect(r.total).toBe(500);
    expect(r.skipped).toMatchObject([{ line: 2, reason: expect.stringContaining("列がずれていて") }]);
  });
  it("囲んでいない桁区切りを、備考などの列が飲み込んでも、違う額で入れない", () => {
    const H = "日付,チャネル,商品名,数量,単価,売上,備考\n";
    const NO_REVENUE = "日付,チャネル,商品名,数量,単価,備考\n";
    const at = "2026-07-01,Amazon,紅茶,";
    for (const [head, line] of [
      [H, "1,1,000,800,"], [H, "1,1,234,800,"], [H, "1,1,234,1234"], [H, "1,1,234,1,234,"], [H, "1,1234,1,234"], [H, "1,1,000,1,000"], [H, "2,1,500,3000"], [H, "1,980,1,078"], [H, "2,1,500,3300"],
      [NO_REVENUE, "1,1,000,"], [NO_REVENUE, "2,2,500,"], [NO_REVENUE, "1,1,000"],
    ]) {
      const r = read(`${at}${line}\n${at}1,900,${head === H ? "900," : ""}\n`, head);
      expect([line, r.total, r.skipped.map((s) => s.line)]).toEqual([line, 900, [2]]);
    }
  });
  it("値引き・行末の「,」・数字の備考・店番がある正しい行は、飛ばさない", () => {
    const at = "2026-07-01,Amazon,紅茶,";
    const H = "日付,チャネル,商品名,数量,単価,売上,店番\n";
    for (const [line, total] of [["1,500,450,001", 450], ["1,500,500,001,", 500], ["2,980,1960,123", 1960], ["1,500,450,", 450], ["10,120,1200,", 1200], ["1,1000,900,,", 900], ["2,500,1100,", 1100], ["1,250,270,", 270]] as const) {
      const r = read(`${at}${line}\n`, H);
      expect([line, r.total, r.skipped]).toEqual([line, total, []]);
    }
    expect(read(`${at}2,980,\n${at}2,980,001\n${at}2,980\n`, "日付,チャネル,商品名,数量,単価,店番\n")).toMatchObject({ total: 1960 * 3, skipped: [] });
    expect(read(`${at}2,980,\n`, "日付,チャネル,商品名,数量,単価\n")).toMatchObject({ total: 1960, skipped: [] });
  });
  it("空の行・カンマだけの行・行末の余分なカンマは、黙って通す", () => {
    const r = read(row("1000", "1000").trim() + ",,\n\n,,,,,,,\n");
    expect([r.rows.length, r.skipped]).toEqual([1, []]);
  });
  it("売上が 数量×単価 と違っても、読める行はどの桁の組でも飛ばさない", () => {
    const amounts = [0, 1, 9, 45, 100, 450, 980, 1000, 12345, 9000000000];
    for (const head of ["数量,単価,売上", "数量,単価,売上,店番", "売上,数量,単価", "単価,数量,売上"])
      for (const q of [1, 2, 10, 120])
        for (const u of amounts)
          for (const v of amounts) {
            const by: Record<string, number | string> = { 数量: q, 単価: u, 売上: v, 店番: "A1" };
            const r = read(`2026-07-01,Amazon,紅茶,${head.split(",").map((h) => by[h]).join(",")}\n`, `日付,チャネル,商品名,${head}\n`);
            expect([head, q, u, r.total, r.skipped]).toEqual([head, q, u, v, []]);
          }
  });
  it("囲んでいない桁区切りは、行末の空欄が省かれていても、黙って違う額にしない（列の並びごとに総当たり）", () => {
    const yen = (n: number) => n.toLocaleString("en-US");
    for (const head of ["数量,単価,売上,備考", "数量,単価,備考", "数量,単価,売上", "単価,数量,売上,備考", "売上,数量,単価,備考", "数量,単価,売上,備考,担当", "単価,数量,備考", "数量,単価,送料,売上,備考"])
      for (const q of [1, 2, 8, 12, 120, 1200])
        for (const u of [120, 440, 700, 980, 1000, 1234, 4600, 128000])
          for (const rate of [1, 1.1, 0.88, 0.7, 0.5])
            for (const [wrap, memo] of [["", ""], ["", "305"], ['"', ""], ['"', "305"]]) {
              const paid = Math.round(q * u * rate);
              const by: Record<string, string> = { 数量: yen(q), 単価: yen(u), 売上: yen(paid), 備考: memo };
              const line = head.split(",").map((h) => (by[h]?.includes(",") ? `${wrap}${by[h]}${wrap}` : (by[h] ?? ""))).join(",").replace(/,+$/, "");
              const r = read(`2026-07-01,Amazon,紅茶,${line}\n`, `日付,チャネル,商品名,${head}\n`);
              const want = head.includes("売上") ? paid : q * u;
              const said = r.skipped.length > 0 || r.notes.some((n) => n.startsWith("2行目は、金額が途中で切れているかもしれません"));
              if (r.total !== want) expect([head, line, said]).toEqual([head, line, true]);
              if (wrap) expect([head, line, r.total]).toEqual([head, line, want]); // 囲んだ行は飛ばさない
            }
  });
  it("原価・定価など、ほかの金額の列で割れても、黙って違う額にしない", () => {
    const yen = (n: number) => n.toLocaleString("en-US");
    const told = (r: ReturnType<typeof read>) => r.skipped.length > 0 || r.notes.some((n) => n.includes("金額が途中で切れているかもしれません"));
    // 以前は読み違えていた形
    const COST = "日付,チャネル,商品名,数量,単価,原価,売上,備考,担当,メモ\n";
    for (const [line, paid] of [["3,1,980,4,158,5,940,,,", 5940], ["1,2,250,3,150,2,250,,,", 2250], ["1,1,584,1,386,1,584,,,", 1584], ["2,1,584,2,772,3,168,,,", 3168]] as const) {
      const r = read(`2026-07-01,Amazon,紅茶,${line}\n`, COST);
      expect([line, r.total === paid || told(r)]).toEqual([line, true]);
    }
    for (const head of ["数量,単価,原価,売上,備考", "原価,数量,単価,売上,備考", "定価,数量,単価,売上,備考,担当", "定価,数量,単価,売上,備考,担当,メモ", "数量,単価,原価,売上,備考,担当,メモ", "数量,単価,売上,原価,備考,担当", "定価,数量,単価,備考,担当", "単価,数量,原価,備考,担当", "売上,原価,数量,単価,備考,担当"])
      for (const q of [1, 2, 3, 12, 120])
        for (const list of [350, 980, 1000, 1584, 4500, 12800])
          for (const [off, tax] of [[1, 1], [0.8, 1], [1, 1.1], [0.5, 0.9]])
            for (const [wrap, memo] of [["", ""], ["", "305"], ['"', ""], ['"', "305"]])
              for (const cost of [0.6, 0.7]) {
                const u = Math.round(list * off);
                const paid = Math.round(q * u * tax);
                const by: Record<string, string> = { 数量: yen(q), 単価: yen(u), 売上: yen(paid), 定価: yen(list), 原価: yen(Math.round(q * list * cost)), 備考: memo };
                const full = head.split(",").map((h) => (by[h]?.includes(",") ? `${wrap}${by[h]}${wrap}` : (by[h] ?? ""))).join(",");
                for (const line of [full, full.replace(/,+$/, "")]) {
                  const r = read(`2026-07-01,Amazon,紅茶,${line}\n`, `日付,チャネル,商品名,${head}\n`);
                  const want = head.includes("売上") ? paid : q * u;
                  if (r.total !== want) expect([head, line, r.total, told(r)]).toEqual([head, line, r.total, true]);
                  if (wrap) expect([head, line, r.total]).toEqual([head, line, want]);
                }
              }
  });
  it("3桁の数が横に並ぶ表でも、固まらん", () => {
    const wide = Array.from({ length: 60 }, (_, i) => `列${i}`).join(",");
    const r = read(`2026-07-01,Amazon,紅茶,${"123,".repeat(60)}1,500,500\n`.repeat(200), `日付,チャネル,商品名,${wide},数量,単価,売上\n`);
    expect([r.rows.length, r.total]).toEqual([200, 100000]);
  });
  it("どちらとも読める行は、入れた上で知らせる", () => {
    const H = "日付,チャネル,商品名,数量,単価,備考\n";
    const r = read("2026-07-01,Amazon,紅茶,2,4,600\n".repeat(6), H);
    expect([r.rows.length, r.notes.at(-1)]).toEqual([6, expect.stringMatching(/^2・3・4・5・6行目など6行は、金額が途中で切れているかもしれません/)]);
    expect(read("2026-07-01,Amazon,紅茶,2,4600,\n", H).notes).toHaveLength(1);
  });
  it("1,000以上の数を1つの欄に書けているファイルは、送料込み・原価と利益のある正しい行を飛ばさない", () => {
    // 以前は読み違えていた形
    const SHIP = "日付,チャネル,商品名,数量,単価,送料,売上,店番\n";
    const at = "2026-07-01,Amazon,紅茶,";
    expect(read([`${at}1,280,520,800,310`, `${at}1,980,520,"1,500",310`, `${at}2,"1,280",0,"2,560",310`, ""].join("\n"), SHIP)).toMatchObject({ total: 4860, skipped: [] });
    // ほかに手がかりの無いファイルの同じ形は、入れて知らせる（正しい送料込みの行の事がある）
    const alone = read(`${at}1,280,520,800,310\n`, SHIP);
    expect([alone.total, alone.skipped, alone.notes.length]).toEqual([800, [], 1]);
    let seed = 7;
    const pick = (from: number[]) => from[(seed = (seed * 48271) % 2147483647) % from.length];
    for (const style of ["囲む", "区切らない"]) {
      const cell = (n: number) => (style === "囲む" && n >= 1000 ? `"${n.toLocaleString("en-US")}"` : String(n));
      let [want, wantProfit] = [0, 0];
      const [ship, profit] = [[] as string[], [] as string[]];
      for (let i = 0; i < 3000; i++) {
        const [q, u, s, off] = [pick([1, 1, 1, 2, 3, 12]), pick([120, 280, 480, 980, 1280, 2480, 12800]), pick([0, 220, 520, 800]), pick([1, 1, 0.9, 0.8])];
        ship.push(at + [q, u, s, q * u + s, pick([101, 205, 310])].map(cell).join(","));
        want += q * u + s;
        const [sale, cost] = [Math.round(q * u * off), Math.round(q * u * 0.6)];
        profit.push(at + [q, u, sale, cost, sale - cost].map(cell).join(","));
        wantProfit += sale;
      }
      const [a, b] = [read(ship.join("\n"), SHIP), read(profit.join("\n"), "日付,チャネル,商品名,数量,単価,売上,原価,利益\n")];
      expect([style, b.total, b.skipped, b.notes]).toEqual([style, wantProfit, [], []]);
      expect([style, a.total, a.skipped.length]).toEqual([style, want, 0]);
    }
  });
  it("単価が全部1,000円未満の店の、送料・原価・利益の列がある正しい行を飛ばさない", () => {
    // 以前は読み違えていた形。¥11,840 が ¥980 になっていた
    const rows: [number, number, number][] = [[2, 280, 800], [1, 380, 210], [3, 480, 520], [2, 780, 800], [4, 350, 520], [1, 980, 0], [2, 650, 370], [1, 480, 520], [4, 80, 520], [2, 98, 210]];
    const quote = (n: number) => (n >= 1000 ? `"${n.toLocaleString("en-US")}"` : `${n}`);
    for (const cell of [String, quote]) {
      for (const cols of ["送料,売上,原価,利益", "送料,売上,原価", "売上,送料,原価", "送料,売上,手数料"]) {
        const line = ([q, u, s]: (typeof rows)[number]) => {
          const cost = Math.round(q * u * 0.6);
          const by: Record<string, number> = { 送料: s, 売上: q * u + s, 原価: cost, 利益: q * u - cost, 手数料: Math.round((q * u + s) * 0.1) };
          return ["2026/7/1", "Shopify", "焼き菓子", q, u, ...cols.split(",").map((c) => cell(by[c]))].join(",");
        };
        const head = `日付,チャネル,商品名,数量,単価,${cols}\n`;
        expect(read(rows.map(line).join("\n"), head)).toMatchObject({ total: rows.reduce((a, [q, u, s]) => a + q * u + s, 0), skipped: [] });
        for (const r of rows) expect([cols, r, read(line(r), head).skipped]).toEqual([cols, r, []]); // 1行だけのファイル
      }
    }
  });
  it("囲んだ行と裸の行が混ざるファイルで、裸の行の額が数量×単価とかけ離れていたら知らせる", () => {
    // 以前は読み違えていた形。行末の空欄が省かれて、列の数では分からない
    const H = "日付,チャネル,商品名,数量,単価,売上,備考,担当\n";
    const good = '2026/7/1,A,紅茶,2,"1,980","3,960",,\n';
    for (const [bare, amount] of [["紅茶,2,980,2,460", 2], ["送料,,,1,500", 1]] as const) {
      const r = read(`${good}2026/7/2,A,${bare}\n`, H);
      expect([r.total, r.notes.length]).toEqual([3960 + amount, 1]);
      expect(r.notes[0]).toContain("3行目は、金額が途中で切れているかもしれません");
    }
    // 頭が3桁でも、行の長さがほかの行と違えば知らせる
    expect(read(`${good}2026/7/2,A,機械,1,124,800,125,600\n`, H).notes).toHaveLength(1);
    expect(read('2026/7/1,A,紅茶,2,"1,980","3,960",,\n2026/7/2,A,送料,,,124,800\n', H).notes).toHaveLength(1);
    // 送料込みの正しい行は知らせない
    expect(read(`${good}2026/7/2,A,紅茶,1,120,640,310,\n`, H).notes).toEqual([]);
    // 額が合う行・値引きの行は、これまでどおり知らせない
    expect(read(`${good}2026/7/2,A,紅茶,2,980,1960,310\n2026/7/2,A,紅茶,1,980,882,310\n`, H).notes).toEqual([]);
  });
  it("額を確かめる相手（売上の列・数量×単価）が無い行は、頭が3桁でも、行の長さが同じでも、割れたかもしれない事を知らせる", () => {
    const told = (body: string, header: string) => read(body, `日付,チャネル,商品名,${header}\n`).notes.some((n) => n.startsWith("3行目は、金額が途中で切れているかもしれません"));
    // 以前は読み違えていた形。備考を書いた正しい行と、割れた行の長さが揃う
    expect(told('2026/7/1,A,機械,1,"4,140",ギフト\n2026/7/2,A,機械,1,124,800\n', "数量,単価,備考")).toBe(true);
    for (const bare of [",,124,800", ",,-124,800", "0,0,124,800"]) expect(told(`2026/7/1,A,機械,1,"4,140","4,140",ギフト\n2026/7/2,A,送料,${bare}\n`, "数量,単価,売上,備考")).toBe(true);
    // 右に3桁の数が無い行・1,000以上を1つの欄に書けた行は、知らせない
    expect(told('2026/7/1,A,機械,1,"4,140",ギフト\n2026/7/2,A,機械,1,124,\n', "数量,単価,備考")).toBe(false);
    expect(told('2026/7/1,A,機械,1,"4,140",ギフト\n2026/7/2,A,機械,1,"124,800",101\n', "数量,単価,備考")).toBe(false);
  });
  it("改行の書き方が混ざっても読む", () => {
    for (const body of [row("500", "500") + row("300", "300"), row("500", "500").replace("\n", "\r\n") + row("300", "300"), row("500", "500").replace("\n", "\r") + row("300", "300")])
      for (const nl of ["\r\n", "\n", "\r"]) expect(read(body, `日付,チャネル,SKU,商品名,カテゴリ,数量,単価,売上${nl}`)).toMatchObject({ total: 800, skipped: [] });
  });
  it("引用符の中の改行は1行と数える", () => {
    const r = read('2026-07-01,Amazon,A,"紅茶\nギフト",食品,1,1000,1000\n' + row("x", "1"));
    expect([r.rows[0].productName, r.skipped[0].line]).toEqual(["紅茶\nギフト", 3]);
  });
});

describe("読めないファイル", () => {
  const error = (csv: string) => {
    const r = parseSalesCsv(csv);
    return r.ok ? "" : r.error;
  };
  it("足りない列は日本語の名前で、入っていた見出しも出す", () => {
    expect(error("注文日,チャネル,商品名,数量,売上\n2026-07-01,Amazon,紅茶,1,1000\n")).toBe(
      "「日付」「単価」の列が見つかりません。1行目の見出しは「注文日、チャネル、商品名、数量、売上」でした。",
    );
  });
  it("空・見出しだけ・引用符の崩れ", () => {
    for (const empty of ["", "\n\n", ",,,\n,,,\n", '""\n', '"","  "']) expect(error(empty)).toBe("ファイルが空です。");
    expect(parseSalesCsv(HEAD)).toEqual({ ok: true, rows: [], skipped: [], notes: [] });
    expect(error(HEAD + '2026-07-01,Amazon,A,"紅茶,食品,1,1000,1000\n')).toMatch(/^2行目の「"」の囲みが崩れ/);
  });
});

describe("売上の列の見出し", () => {
  const at = "2026-07-01,Amazon,紅茶,10,1000";
  const H = "日付,チャネル,商品名,数量,単価";
  it.each(["売上", "売上高", "売上金額", "売上合計", "合計", "合計金額", "売上(税込)", "売上（税抜）", "売上金額(円)", "売上 [円]", "Total", "Amount (JPY)", "販売金額"])(
    "「%s」の額をそのまま使う（数量×単価にしない）", (name) => {
      expect(read(`${at},8000\n${at},9000\n`, `${H},${name}\n`)).toMatchObject({ total: 17000, notes: [] });
    });
  it.each(["千円", "百万円", "万円", "単位：千円", "税込・千円", "USD", "$", "件数", "前年", "予定", "%"])("（）の中が円と決まらん「売上（%s）」は、円の売上に使わず知らせる", (unit) => {
    for (const name of ["売上", "売上金額", "Amount"]) {
      const r = read("2026-07-01,Amazon,紅茶,1200,980,1176\n", `${H},${name}（${unit}）\n`);
      expect([r.total, r.notes]).toEqual([1176000, [`「${name}（${unit}）」は円の額の列か分からないので、数量×単価で計算しました。使っていない列は「${name}（${unit}）」です。`]]);
    }
  });
  it.each(["税込", "税抜き", "円", "¥", "￥", "JPY", "税込・円", "円、税込", "税込/送料込", "単位：円", "Tax incl.", "円)(税込"])("「売上（%s）」は、そのまま読む", (unit) => {
    expect(read("2026-07-01,Amazon,紅茶,2,980,1500\n", `日付,チャネル,商品名,数量,単価(${unit}),売上(${unit})\n`)).toMatchObject({ total: 1500, notes: [] });
  });
  it("単価・数量の単位が読めない時は、入れずに訳を出す", () => {
    const error = (head: string) => {
      const r = parseSalesCsv(`${head}\n2026-07-01,Amazon,紅茶,1,1,1\n`);
      return r.ok ? "" : r.error;
    };
    expect(error("日付,チャネル,商品名,数量,単価（千円）,備考")).toBe("「単価（千円）」は、円の額の列か分からないので読めません。円の額に直して、見出しを「単価」にしてから入れてください。");
    expect(error("日付,チャネル,商品名,数量(千個),単価,備考")).toContain("「数量(千個)」は、売れた数の列か分からないので読めません。");
    expect(error("日付,チャネル,商品名,数量(箱),単価(1個あたり),備考")).toBe("");
  });
  it("単位が書かれていなくても、数量×単価と10倍以上違う行が多ければ知らせる", () => {
    const line = (v: number) => `2026-07-01,Amazon,紅茶,1200,980,${v}\n`;
    expect(read([1176, 1176, 1176000].map(line).join(""), `${H},売上\n`).notes).toEqual(["売上の額が、数量×単価と10倍以上違う行が2行あります。「千円」などの単位で書かれていないか、元のCSVと見比べてください。"]);
    expect(read([1176, 1176000, 800000, 0].map(line).join(""), `${H},売上\n`).notes).toEqual([]);
  });
  it("売上の列が見つからない時は、数量×単価で計算した事と、使わない列を知らせる", () => {
    expect(read(`${at},8000\n`, `${H},お支払い\n`)).toMatchObject({ total: 10000, notes: ["売上の列が見つからないので、数量×単価で計算しました。使っていない列は「お支払い」です。"] });
    expect(read(`${at}\n`, `${H}\n`).notes).toEqual(["売上の列が見つからないので、数量×単価で計算しました。"]);
  });
  it("売上らしい列が2つある時は、どちらを使ったかを知らせる", () => {
    expect(read(`${at},8000,8800\n`, `${H},売上(税抜),売上(税込)\n`)).toMatchObject({ total: 8000, notes: ["売上には「売上(税抜)」の列を使いました。「売上(税込)」は使っていません。"] });
    expect(read(`${at},500,8000\n`, `${H},小計,売上高\n`)).toMatchObject({ total: 8000, notes: ["売上には「売上高」の列を使いました。「小計」は使っていません。"] });
  });
  it("同じ名の列が2つある時は、左から何列目を使ったかを知らせる", () => {
    expect(read(`${at},8000,9000\n`, `${H},売上,売上\n`)).toMatchObject({ total: 8000, notes: ["売上には「売上」（6列目）の列を使いました。「売上」（7列目）は使っていません。"] });
    // 別の名の列（月の分け方・店の分け方が変わる）
    expect(read("2026-06-30,2026-07-01,Amazon,紅茶,1,500,500\n", "受注日,売上日,チャネル,商品名,数量,単価,売上\n").notes).toEqual(["日付には「受注日」の列を使いました。「売上日」は使っていません。"]);
    expect(read("2026-07-01,EC,渋谷,紅茶,1,500,500\n", "日付,販売チャネル,店舗,商品名,数量,単価,売上\n").notes).toEqual(["チャネルには「販売チャネル」の列を使いました。「店舗」は使っていません。"]);
    expect(read(`${at},8000,900\n`, `${H},売上,単価(税抜)\n`)).toMatchObject({ total: 8000, notes: ["単価には「単価」の列を使いました。「単価(税抜)」は使っていません。"] });
  });
  it("要る列の名前の後ろに（）が付いても読む", () => {
    expect(read(`${at}\n`, "日付（注文）,チャネル,商品名,数量(個),単価(税抜)\n").total).toBe(10000);
  });
});

it("見出しの大文字小文字・全角・空白の違いは同じと見る", () => {
  expect(read("2026-07-01,Amazon,紅茶,2,980\n", "Date,CHANNEL,Product Name,Ｑｔｙ,unit_price\n").total).toBe(1960);
});

describe("文字コード（Medium-4）", () => {
  // 日付,チャネル,商品名,数量,単価,売上 / 2026/7/1,Amazon,髙級紅茶①,2,"\1,000","\2,000"（cp932）
  const cp932 = Buffer.from(
    "93fa95742c83608383836c838b2c8fa4956996bc2c9094" + "97ca2c925089bf2c94848fe30d0a323032362f372f312c416d617a6f6e2ceee08b898d6792838740" + "2c322c225c312c303030222c225c322c303030220d0a",
    "hex",
  );
  it("Shift_JIS（Excel の既定の CSV）を読む", () => {
    const { rows } = read(decodeCsv(cp932), "");
    expect(rows).toMatchObject([{ date: "2026-07-01", productName: "髙級紅茶①", unitPrice: 1000, revenue: 2000 }]);
  });
  it("UTF-8 は BOM の有る無しを問わず読む", () => {
    for (const bom of ["", "\uFEFF"]) expect(read(decodeCsv(Buffer.from(bom + HEAD + row("1000", "1000"))), "").total).toBe(1000);
  });
  it("CSV でない物（Excel のファイル等）は、保存し直しを頼む", () => {
    expect(() => decodeCsv(new Uint8Array([0x50, 0x4b, 3, 4, 0xff, 0xfe, 0xfd, 0x80]))).toThrow(/「CSV」で保存し直して/);
  });
});

describe("合計の行と、取り消しの行", () => {
  const all = (body: string, more = "") => {
    const r = parseSalesCsv(`日付,チャネル,商品名,数量,単価,売上${more}\n${body}`);
    if (!r.ok) throw new Error(r.error);
    return { sum: r.rows.reduce((s, x) => s + x.revenue, 0), skipped: r.skipped, notes: r.notes };
  };
  const tea = "2026-07-01,Amazon,紅茶,1,1000,1000";
  it.each(["2026-07-31,Amazon,合計,1,1000,1000", "2026-07-31,合計,,,,1000", "2026-07-31,Amazon,小 計,1,1000,1000", "2026-07-31,【総計】,-,1,1000,1000", "2026-07-31,Amazon,月合計,,,1000", "2026-07-31,Total,Grand Total,1,1000,1000", "2026-07-31,Amazon,合計（税込）,1,1000,1000", "2026-07-31,Amazon,合計金額,1,1000,1000"])(
    "日付の入った合計の行は、足さずに知らせる：%s", (line) => {
      const r = all(`${tea}\n${line}\n`);
      expect([r.sum, r.skipped]).toEqual([1000, [{ line: 3, reason: expect.stringMatching(/^合計の行です「.+」$/) }]]);
    });
  it("合計の字を含むだけの名前は、足したうえで知らせる", () => {
    const r = all(`${tea}\n2026-07-31,Amazon合計,全商品,1,1000,1000\n`);
    expect([r.sum, r.skipped, r.notes]).toEqual([2000, [], [expect.stringMatching(/^3行目は、名前が「合計」「小計」などで終わっています。売上に入れています。/)]]);
    expect(all("2026-07-01,Amazon,合計金額計算ノート,1,1000,1000\n2026-07-01,Amazon,腕時計,1,500,500\n")).toEqual({ sum: 1500, skipped: [], notes: [] });
  });
  it.each(["Amazon 計", "7月計", "売上計", "全店計", "Amazon Total", "Amazon合計（税込）", "東京店小計:"])("合計の行かもしれない名前も、足したうえで知らせる：%s", (name) => {
    const r = all(`${tea}\n2026-07-31,Amazon,${name},1,1000,1000\n`);
    expect([r.sum, r.skipped, r.notes.length]).toEqual([2000, [], 1]);
  });
  it.each([["ステータス", "キャンセル"], ["ステータス", "返品受付"], ["状態", "返金処理済み"], ["注文状況", "全額返金"], ["Status", "Cancelled by customer"], ["Status", "Refund"], ["ステータス", "キャンセル済み"], ["状態", "取消"], ["備考", "返品"], ["Financial Status", "refunded"], ["キャンセル日", "2026/7/2"], ["キャンセル", "1"]])(
    "取り消しの印が付いた行は、足したうえで知らせる：%s＝%s", (name, value) => {
      const r = all(`${tea},${value}\n${tea},\n`, `,${name}`);
      expect([r.sum, r.notes]).toEqual([2000, [expect.stringMatching(/^2行目は、取り消しか返品の印が付いています。売上に入れています。/)]]);
    });
  it.each([["ステータス", "発送済み"], ["ステータス", "返品不可"], ["Status", "Not cancelled"], ["備考", "キャンセル待ちの客"], ["キャンセル日", ""], ["キャンセル", "なし"], ["キャンセル", "0"], ["キャンセル料", "500"]])(
    "取り消しではない行は知らせない：%s＝%s", (name, value) => {
      expect(all(`${tea},${value}\n`, `,${name}`).notes).toEqual([]);
    });
  it("額がマイナスの返品の行は、もう引かれているので知らせない", () => {
    expect(all("2026-07-01,Amazon,紅茶,-1,1000,-1000,返品\n", ",ステータス").notes).toEqual([]);
  });
});

it("3桁の列が並ぶ5万行の表でも、長く固まらん", () => {
  const body = "2026-07-01,Amazon,101,102,103,104,紅茶,105,106,107\n".repeat(50_000);
  const from = performance.now();
  const r = parseSalesCsv(`日付,チャネル,列1,列2,列3,列4,商品名,数量,単価,売上\n${body}`);
  expect(r.ok).toBe(true);
  expect(performance.now() - from).toBeLessThan(5000);
});

it("落とせる見本のCSVが、知らせ無しでそのまま読める", () => {
  const r = parseSalesCsv(decodeCsv(readFileSync("public/csv-mihon.csv")));
  expect(r).toMatchObject({ ok: true, skipped: [], notes: [] });
  expect(r.ok && [r.rows.length, r.rows.reduce((s, x) => s + x.revenue, 0)]).toEqual([6, 27100]);
});
