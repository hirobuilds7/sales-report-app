import Papa from "papaparse";
import { cut } from "./cut";
import type { SalesRow, SkippedRow } from "./types";

const HEADER_ALIASES: Record<keyof SalesRow, string[]> = {
  date: ["日付", "date", "受注日", "売上日"],
  channel: ["チャネル", "channel", "販売チャネル", "店舗"],
  sku: ["SKU", "sku", "商品コード"],
  productName: ["商品名", "product", "productName", "商品"],
  category: ["カテゴリ", "category", "カテゴリー"],
  quantity: ["数量", "quantity", "qty", "個数"],
  unitPrice: ["単価", "unitPrice", "price"],
  // 前の物ほど優先する
  revenue: ["売上", "売上金額", "売上高", "売上額", "売上合計", "revenue", "sales", "販売金額", "販売額", "金額", "合計金額", "合計", "総額", "小計", "amount", "total"],
};

/** 見出しの比べ方。大文字と小文字・全角と半角・空白と _ - の違いは同じと見る。後ろの（）は中身（tags）を分けて持つ */
function readHeader(s: string): { key: string; tags: string[] } {
  let key = s.normalize("NFKC").toLowerCase().replace(/[\s_-]/g, "");
  const tags: string[] = [];
  for (let m; (m = key.match(/^(.+)[([]([^()[\]]*)[)\]]$/)); key = m[1]) tags.push(m[2]);
  return { key, tags };
}
const headerKey = (s: string) => readHeader(s).key;

/** 金額の見出しの（）で、円の額と決まっている書き方。ここに無い物（千円・USD・件数・前年など）は、円の売上と決めてかからない */
const YEN_TAG =
  /^(?:税込み?|税抜き?|税別|内税|外税|円|¥|\\|jpy|yen|日本円|単位|金額|価格|総額|合計|実績|確定|注文|受注|販売|(?:送料|手数料|消費税)(?:込み?|抜き?|別|含む)|(?:値引き?|割引)後|1[個点本枚](?:あたり|当たり)?|incl|excl|included|excluded|tax|[・、,./:+])*$/;
/** 数量の見出しの（）で、書いてある数がそのまま売れた数にならない物 */
const NOT_COUNT_TAG = /[百千万億%]|ダース|doz|率|前年|予定|目標|計画|累計|在庫/;
const usable = (field: keyof SalesRow, tags: string[]) =>
  field === "unitPrice" || field === "revenue" ? tags.every((t) => YEN_TAG.test(t)) : field !== "quantity" || !tags.some((t) => NOT_COUNT_TAG.test(t));

const REQUIRED = ["date", "channel", "productName", "quantity", "unitPrice"] as const;

/** CSV の中身を文字にする。UTF-8 で読めない時は Shift_JIS（日本語の Excel が「CSV」で保存した形）で読む */
export function decodeCsv(bytes: ArrayBuffer | Uint8Array): string {
  for (const encoding of ["utf-8", "shift_jis"]) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      // 次の文字コードで読む
    }
  }
  throw new Error("CSVとして読めませんでした。Excelのファイルは「CSV」で保存し直してから入れてください。");
}

// 2026-07-01／2026/7/1／2026.7.1／2026年7月1日。後ろに曜日・時刻・時差が付いてもよい（NFKC の後に当てる）
const DATE_PATTERN =
  /^(\d{4})(?:([-/.])(\d{1,2})\2(\d{1,2})|年(\d{1,2})月(\d{1,2})日)\s*(?:\([日月火水木金土](?:曜日?)?\))?(?:[T\s]\s*(\d{1,2})[:時](\d{1,2})(?:[:分](\d{1,2})?(?:\.\d+)?秒?)?\s*(Z|UTC|JST|[+-]\d{2}:?\d{2})?)?$/i;

const HOUR_MS = 60 * 60 * 1000;

/**
 * 日付を YYYY-MM-DD に揃える。読めない形は null（月と日の順が分からない 7/1/2026 等は当て推量しない）。
 * 時差が書いてある時刻は日本時間の日付に直す（2026-06-30T20:00:00Z は日本では 7月1日）。
 */
export function parseDate(raw: string): string | null {
  const m = raw.normalize("NFKC").trim().match(DATE_PATTERN);
  if (!m) return null;
  const [y, mo, d] = [m[1], m[3] ?? m[5], m[4] ?? m[6]].map(Number);
  if (y < 1900) return null; // Date.UTC は 0〜99 年を 1900 年代と読む
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null; // 2月30日など
  const [hour, minute, second] = [m[7], m[8], m[9]].map((v) => Number(v ?? 0));
  if (minute > 59 || second > 59 || hour > 24 || (hour === 24 && minute + second > 0)) return null; // 25時99分など
  const zone = m[10]?.toUpperCase();
  if (zone && zone !== "JST") {
    const [, sign, h, min] = zone.match(/([+-])(\d{2}):?(\d{2})/) ?? ["", "+", "0", "0"];
    const offset = (sign === "-" ? -1 : 1) * (Number(h) + Number(min) / 60);
    day.setTime(day.getTime() + (Number(m[7]) + Number(m[8]) / 60 + 9 - offset) * HOUR_MS);
  }
  return day.getUTCFullYear() > 9999 ? null : day.toISOString().slice(0, 10);
}

/** 数を読む。桁区切り・¥・円・全角・マイナス（-／▲／△／かっこ）を受ける。読めない時は null（「000」は、囲んでいない「1,000」の切れ端） */
export function parseNumber(raw: string): number | null {
  const t = raw.normalize("NFKC").replace(/\s/g, "").replace(/[\u2212\u2013]/g, "-");
  // 「\」は Shift_JIS の円記号
  const m = t.match(/^(\(?)([-+▲△]?)[¥\\]?([-+▲△]?)(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(\.\d+)?円?(\)?)$/);
  if (!m) return null;
  const [, open, sign1, sign2, int, frac = "", close] = m;
  if (Boolean(open) !== Boolean(close) || [open, sign1, sign2].filter(Boolean).length > 1) return null;
  const n = Number(int.replaceAll(",", "") + frac);
  return open || /[-▲△]/.test(sign1 + sign2) ? -n : n;
}

/** 1つの額・数の上限（1兆）。越える物は書き違いと見る。これより大きいと、足した額が AI の口の上限（api-input.ts の num）に当たる */
const MAX_AMOUNT = 1_000_000_000_000;

/** 1行が丸ごと合計の行（チャネル・商品名などの欄に「合計」とだけ書いてある） */
const TOTAL_ROW = /^(?:当?[年月日週]|期間|店舗|全体)?(?:合計|小計|総計|総合計|累計|計)(?:金?額)?(?:税込み?|税抜き?)?$|^(?:sub|grand)?total$/i;
const isTotal = (s: string) => TOTAL_ROW.test(s.normalize("NFKC").replace(/[\s_:【】[\]()<>*-]/g, ""));
/** 「Amazon合計」「7月計」のように、合計の行かもしれない名前（本当の商品名かもしれないので、飛ばさずに知らせる）。「時計」「体温計」は拾わない */
const TOTAL_LIKE = /(?:(?:合計|小計|総計)(?:金?額)?|(?:[\s_]|[年月日週期店]|売上|全体)計|(?:^|[\s_])(?:sub|grand)?total)\s*(?:[(\[【].*)?[)\]】:]?$/i;
const isTotalLike = (s: string) => TOTAL_LIKE.test(s.normalize("NFKC").trim());
/** 取り消し・返品と決まっている書き方。使っていない列のどこにあっても、この字だけなら取り消しと見る */
const CANCELLED = /^(?:注文)?(?:キャンセル|取り?消し?|返品|返金|cancell?ed|cancel|refunded|returned|voided)(?:済み?|完了)?$/i;
/** 注文の状態を書く列なら、「返金処理済み」「Cancelled by customer」のように字を含むだけでも取り消しと見る */
const STATUS_COLUMN = /状態|状況|ステータス|status/;
const CANCEL_WORD = /キャンセル|取り?消|返品|返金|cancel|refund|returned|void/i;
const NOT_CANCEL_WORD = /不可|なし|無し|対象外|^(?:not?|non|un)/i;
/** 取り消した日や印を書く列。空・0・「なし」のほかが書いてあれば、取り消しと見る */
const CANCEL_COLUMN = /^(?:キャンセル|取り?消し?|cancell?ed|cancel)(?:日時?|済み?|フラグ|有無|at|date)?$/;
const NOT_CANCELLED = /^(?:|0|-|×|なし|無し?|いいえ|未|false|no|n)$/i;

export type ParseResult =
  /** notes＝読めたが、額の出し方で知っておいてほしい事 */
  | { ok: true; rows: SalesRow[]; skipped: SkippedRow[]; notes: string[] }
  | { ok: false; error: string };

const shorten = (s: string, max = 20) => (s.length > max ? `${cut(s, max)}…` : s);

export function parseSalesCsv(csvText: string): ParseResult {
  if (!csvText.trim()) return { ok: false, error: "ファイルが空です。" };

  const parsed = Papa.parse<string[]>(csvText.replace(/\r\n?/g, "\n")); // 改行の書き方が混ざった CSV も読む
  const broken = parsed.errors.find((e) => e.type === "Quotes");
  if (broken) {
    return { ok: false, error: `${(broken.row ?? 0) + 1}行目の「"」の囲みが崩れていて読めませんでした。` };
  }
  const table = parsed.data;
  const headerAt = table.findIndex((r) => r.some((c) => c.trim()));
  if (headerAt < 0) return { ok: false, error: "ファイルが空です。" }; // カンマや "" だけ
  const headers = table[headerAt].map((h) => h.trim());
  const read = headers.map(readHeader);
  const headerKeys = read.map((h) => h.key);

  const column = {} as Record<keyof SalesRow, number>;
  for (const [field, names] of Object.entries(HEADER_ALIASES) as [keyof SalesRow, string[]][]) {
    const at = names.map((n) => read.findIndex((h) => h.key === headerKey(n) && usable(field, h.tags)));
    column[field] = at.find((i) => i >= 0) ?? -1;
  }
  /** 名前は合うのに、（）の単位で使えない列 */
  const wrongUnit = (f: keyof SalesRow) => {
    const keys = HEADER_ALIASES[f].map(headerKey);
    return read.flatMap((h, i) => (keys.includes(h.key) && !usable(f, h.tags) ? [i] : []));
  };
  const missing = REQUIRED.filter((f) => column[f] < 0);
  const unit = missing.find((f) => wrongUnit(f).length > 0);
  if (unit) {
    const [name, what] = unit === "quantity" ? ["数量", "売れた数"] : ["単価", "円の額"];
    return { ok: false, error: `「${shorten(headers[wrongUnit(unit)[0]])}」は、${what}の列か分からないので読めません。${what}に直して、見出しを「${name}」にしてから入れてください。` };
  }
  if (missing.length > 0) {
    return {
      ok: false,
      error: `${missing.map((f) => `「${HEADER_ALIASES[f][0]}」`).join("")}の列が見つかりません。1行目の見出しは「${shorten(headers.join("、"), 60)}」でした。`,
    };
  }

  /** 列の名。同じ名の列が2つある時は、左から何列目かも付ける */
  const listed = (at: number[]) =>
    at.map((i) => `「${shorten(headers[i])}」${headers.filter((h) => h === headers[i]).length > 1 ? `（${i + 1}列目）` : ""}`).join("");
  const unused = headers.map((_, i) => i).filter((i) => headers[i] && !Object.values(column).includes(i));
  const revenueKeys = HEADER_ALIASES.revenue.map(headerKey);
  const alsoRevenue = unused.filter((i) => revenueKeys.includes(headerKeys[i]));
  const notes: string[] = [];
  if (column.revenue < 0) {
    const other = listed(wrongUnit("revenue"));
    notes.push(`${other ? `${other}は円の額の列か分からないので、` : "売上の列が見つからないので、"}数量×単価で計算しました。${unused.length > 0 ? `使っていない列は${listed(unused.slice(0, 10))}です。` : ""}`);
  } else if (alsoRevenue.length > 0) {
    notes.push(`売上には${listed([column.revenue])}の列を使いました。${listed(alsoRevenue)}は使っていません。`);
  }
  for (const f of REQUIRED) {
    const names = HEADER_ALIASES[f].map(headerKey);
    const same = unused.filter((i) => names.includes(headerKeys[i])); // 受注日と売上日のように、別の名でも同じ
    if (same.length > 0) notes.push(`${HEADER_ALIASES[f][0]}には${listed([column[f]])}の列を使いました。${listed(same)}は使っていません。`);
  }

  const rows: SalesRow[] = [];
  const skipped: SkippedRow[] = [];
  let unsure: number[] = [];
  const maybe: number[] = [];
  const totalLike: number[] = [];
  const cancelled: number[] = [];
  const budget = { left: MAX_REJOINS_IN_FILE };
  /** 使っていない列から、取り消し・返品の印を探す */
  const isCancelled = (record: string[]) =>
    unused.some((i) => {
      const c = (record[i] ?? "").normalize("NFKC").replace(/\s/g, "");
      if (STATUS_COLUMN.test(headerKeys[i]) && CANCEL_WORD.test(c) && !NOT_CANCEL_WORD.test(c)) return true;
      return CANCELLED.test(c) || (CANCEL_COLUMN.test(headerKeys[i]) && !NOT_CANCELLED.test(c));
    });
  // 1,000以上の数を1つの欄に書けているファイルなら、桁割れの疑いを1段ゆるめる（送料込み・値引きの正しい行を飛ばさないように）
  const wholeRows = table.filter((record, i) => i > headerAt && writesWhole(record, column));
  const whole = wholeRows.length > 0;
  const lengths = new Set(wholeRows.map((record) => record.length));
  table.forEach((record, i) => {
    if (i <= headerAt || record.every((c) => !c.trim())) return;
    const total = (["channel", "sku", "productName", "category"] as const).map((f) => record[column[f]] ?? "").find(isTotal);
    if (total) {
      skipped.push({ line: i + 1, reason: `合計の行です「${shorten(total.trim())}」` });
      return;
    }
    let split = checkSplit(record, column, headers.length, budget);
    if (split === "likely") split = whole ? "unsure" : "split";
    else if (split === "close") split = whole ? "maybe" : "unsure";
    else if (split === "far") split = lengths.has(record.length) ? "maybe" : "unsure"; // 行の長さがほかと違えば、割れて延びた見込みがある
    const row = split === "split" ? SPLIT : readRow(record, column);
    if (typeof row === "string") {
      skipped.push({ line: i + 1, reason: row });
      return;
    }
    rows.push(row);
    if (isTotalLike(row.channel) || isTotalLike(row.productName)) totalLike.push(i + 1);
    if (row.revenue > 0 && isCancelled(record)) cancelled.push(i + 1);
    if (split === "unsure") unsure.push(i + 1);
    if (split === "maybe") maybe.push(i + 1);
  });
  if (unsure.length > 0 || skipped.some((x) => x.reason === SPLIT)) unsure = [...unsure, ...maybe].sort((a, b) => a - b);
  if (unsure.length > 0) {
    notes.push(
      `${lineList(unsure)}は、金額が途中で切れているかもしれません。「1,234」を「"」で囲まずに書くと、「1」と「234」の2つに分かれます。元のCSVと額を見比べてください。`,
    );
  }
  if (totalLike.length > 0) notes.push(`${lineList(totalLike)}は、名前が「合計」「小計」などで終わっています。売上に入れています。合計の行なら、CSVから消して入れ直してください。`);
  if (cancelled.length > 0) notes.push(`${lineList(cancelled)}は、取り消しか返品の印が付いています。売上に入れています。数えない時は、CSVから消して入れ直してください。`);
  const priced = column.revenue < 0 ? [] : rows.filter((r) => r.revenue && r.quantity * r.unitPrice);
  const far = priced.filter((r) => Math.abs(Math.log10(Math.abs(r.revenue / (r.quantity * r.unitPrice)))) >= 1).length;
  if (far * 2 > priced.length) {
    notes.push(`売上の額が、数量×単価と10倍以上違う行が${far.toLocaleString()}行あります。「千円」などの単位で書かれていないか、元のCSVと見比べてください。`);
  }
  return { ok: true, rows, skipped, notes };
}

/** 「3・5行目」「1・2・3・4・5行目など120行」 */
const lineList = (at: number[]) => `${at.slice(0, 5).join("・")}行目${at.length > 5 ? `など${at.length.toLocaleString()}行` : ""}`;

const SPLIT = "列がずれていて、どれが金額か決められません（金額の「,」を「\"」で囲んでいない時に起きます）";

/** 数量×単価と、売上の額が合うか。税込の額（8%・10%）も合うと見る */
const matches = (net: number, paid: number) => [1, 1.08, 1.1].some((tax) => Math.abs(net * tax - paid) < 1);

/** 「1」「234」を「1,234」と読めるなら、つなげた字。読めない時は null */
function join(record: string[], i: number): string | null {
  const [a, b] = [record[i] ?? "", record[i + 1] ?? ""].map((c) => c.normalize("NFKC").trim());
  return /\d$/.test(a) && /^\d{3}\b/.test(b) && parseNumber(`${a},${b}`) !== null ? `${a},${b}` : null;
}

/** 桁区切りが割れていたと見て、つなぎ直した行を順に出す（元の行は出さない）。i から last の列までを見る */
function* rejoined(record: string[], last: number, i = 0): Generator<string[]> {
  for (; i <= last; i++) {
    const whole = join(record, i);
    if (whole === null) continue;
    const fixed = [...record.slice(0, i), whole, ...record.slice(i + 2)];
    yield fixed;
    yield* rejoined(fixed, last, i); // 1,234,567 と、右の列の割れ
  }
}

/** 単価か売上に、1,000以上の数が1つの欄で書けている行か（左の列の割れで、ほかの列の番号が流れ込んだ物は数えない。額が数量×単価と合えば割れていない） */
function writesWhole(record: string[], column: Record<keyof SalesRow, number>): boolean {
  const [q, u, paid] = [column.quantity, column.unitPrice, column.revenue].map((at) => parseNumber(record[at] ?? "") ?? NaN);
  if (Math.abs(paid) >= 1000 && matches(q * u, paid)) return true;
  return [column.unitPrice, column.revenue].some(
    (at) => at >= 0 && Math.abs(parseNumber(record[at] ?? "") ?? 0) >= 1000 && !record.slice(0, at).some((_, i) => join(record, i) !== null),
  );
}

/** つなぎ直しを試す数の上限。3桁の数の列が並ぶ表で、組み合わせが増えすぎないように */
const MAX_REJOINS = 500;
/** 1つのファイル全体での上限。3桁の列が並ぶ大きい表で、画面が固まらないように（どの行も最初の8通りまでは必ず試し、上限に数えない） */
const MAX_REJOINS_IN_FILE = 200_000;

/**
 * 囲んでいない桁区切りの「,」（1,234 が「1」と「234」の2列になる）で、列がずれた行か。
 * ずれた分を備考などの空の列が飲み込むと、列の数だけでは分からない。原価などほかの列で割れてもずれる。
 * そこで、つなぎ直した読み方を全部並べ、数量×単価と売上の合い方で元の読み方と比べる。
 * split＝ずれている（飛ばす）・likely＝たぶんずれている・unsure＝どちらとも読める（入れて知らせる）
 * close＝どちらとも読めるが、元の読み方の額は数量×単価に合うか近い・far＝額は離れているが、単価も売上も3桁以上ある（送料込みなど）
 * maybe＝たぶんこのままでよい（同じファイルにずれた行がある時だけ知らせる）・ok＝ほかの読み方が無い
 */
function checkSplit(record: string[], column: Record<keyof SalesRow, number>, width: number, budget: { left: number }): "split" | "likely" | "unsure" | "close" | "far" | "maybe" | "ok" {
  if (record.slice(width).some((c) => c.trim())) return "split";
  const text = (r: string[], f: keyof SalesRow) => (r[column[f]] ?? "").normalize("NFKC").trim();
  /** その行の額と、数量×単価との合い方 */
  const read = (r: string[]) => {
    const [q, u, paid] = (["quantity", "unitPrice", "revenue"] as const).map((f) => parseNumber(text(r, f)) ?? NaN);
    const net = q * u;
    if (!text(r, "revenue")) return { amount: net, fit: "比べられない" };
    if (!net) return { amount: paid, fit: "比べられない" };
    const rate = Math.abs(paid / net);
    return { amount: paid, fit: matches(net, paid) ? "合う" : rate >= 0.5 && rate <= 1.2 ? "近い" : "遠い" };
  };
  const given = read(record);
  const sure = given.fit === "合う" || given.fit === "近い"; // 近い＝値引き
  // 割れた「2,460」の頭は1〜2桁になる事が多い
  const under = (n: number) => [column.unitPrice, column.revenue].some((at) => Math.abs(parseNumber(record[at] ?? "") ?? n) < n);
  const either = sure ? "close" : under(given.fit === "比べられない" ? 1000 : 100) ? "unsure" : "far"; // 確かめる相手が無ければ、3桁でも切れ端と疑う
  if (given.fit === "合う" && Math.abs(given.amount) >= 1000) return "ok"; // 割れた切れ端は3桁まで

  const last = Math.max(column.quantity, column.unitPrice, column.revenue);
  // 数量の割れ「2,980」は、売上が無ければ 2個・980円と見るほかない
  const pieces = record.flatMap((_, i) => (i <= last && (i !== column.quantity || text(record, "revenue")) && join(record, i) !== null ? [i] : []));
  const zeros = pieces.some((i) => record[i + 1].normalize("NFKC").trim() === "000"); // 「1,000」の切れ端（店番などの「001」は通す）
  if (given.fit !== "合う" && zeros) return "split";
  if (given.fit !== "合う" && pieces.length > 0 && record.length > width) return "likely"; // 行末に余分な「,」があって、額も合わない

  const found = new Set<string>();
  let tried = 0;
  for (const r of rejoined(record, last)) {
    if (++tried > MAX_REJOINS || (tried > 8 && --budget.left < 0)) return either;
    const { amount, fit } = read(r);
    const readable = parseDate(text(r, "date")) && text(r, "channel") && text(r, "productName") && (["quantity", "unitPrice"] as const).every((f) => !text(r, f) || parseNumber(text(r, f)) !== null);
    if (readable && !Number.isNaN(amount) && amount !== given.amount) found.add(fit);
  }
  if (found.size === 0) return "ok";
  if (found.has("合う")) return "split";
  if (found.has("近い")) return sure ? either : under(10) ? "likely" : "unsure"; // 2桁以上なら、送料込みの正しい行の見込みがある
  return sure && !zeros && Math.abs(given.amount) >= 100 ? "maybe" : either; // 1円・2円は切れ端の見込みが高い
}

/** 1行を読む。読めない時は飛ばす理由を返す */
function readRow(record: string[], column: Record<keyof SalesRow, number>): SalesRow | string {
  const cell = (f: keyof SalesRow) => (record[column[f]] ?? "").trim();

  if (!cell("date")) return "日付が空です";
  const date = parseDate(cell("date"));
  if (!date) return `日付が読めません「${shorten(cell("date"))}」`;
  const channel = cell("channel");
  if (!channel) return "チャネルが空です";
  const productName = cell("productName");
  if (!productName) return "商品名が空です";

  // 書いてあるのに読めない数が1つでもあれば飛ばす。空の欄は、売上が分かる行なら 0 と見る（送料・値引きだけの行）
  const read = { quantity: 0, unitPrice: 0, revenue: 0 };
  for (const f of ["quantity", "unitPrice", "revenue"] as const) {
    if (!cell(f)) continue;
    const n = parseNumber(cell(f));
    if (n === null) return `${HEADER_ALIASES[f][0]}が読めません「${shorten(cell(f))}」`;
    if (Math.abs(n) > MAX_AMOUNT) return `${HEADER_ALIASES[f][0]}が大きすぎます「${shorten(cell(f))}」`;
    read[f] = n;
  }
  // 売上が書いてあれば、0 でもマイナスでもその額を使う（返品・値引き）。空の時だけ 数量×単価
  if (!cell("revenue")) {
    if (!cell("quantity") || !cell("unitPrice")) return "売上も、数量と単価の組も書かれていません";
    read.revenue = read.quantity * read.unitPrice;
    if (Math.abs(read.revenue) > MAX_AMOUNT) return "売上（数量×単価）が大きすぎます";
  }
  return {
    date,
    channel,
    sku: cell("sku"), // 無ければ空のまま（どの商品と同じかは aggregate.ts が決める）
    productName,
    category: cell("category") || "未分類",
    ...read,
  };
}
