// 複数ファイル（High-3）と、ブラウザへの保存（Medium-3）
import { describe, expect, it, vi } from "vitest";
import { fileNames, isSample, makeDataset, mergeFiles, overlaps, readStored, SAMPLE_NAME, writeStored } from "@/lib/dataset";
import { openSample } from "@/lib/open-sample";
import { readSalesFiles } from "@/lib/read-files";
import { currentDataset, setDataset } from "@/lib/store";
import type { SalesFile } from "@/lib/types";

const HEAD = "日付,チャネル,SKU,商品名,カテゴリ,数量,単価,売上\n";
const file = (name: string, body: string, head = HEAD) => ({
  name,
  arrayBuffer: async () => new TextEncoder().encode(head + body).buffer as ArrayBuffer,
});
const amazon = file("amazon.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000\n");
const rakuten = file("rakuten.csv", "2026-07-01,楽天,A,紅茶,食品,1,3000,3000\n");
const load = async (...files: ReturnType<typeof file>[]): Promise<SalesFile[]> => {
  const r = await readSalesFiles(files);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.files;
};
const total = (files: SalesFile[]) => makeDataset(files).rows.reduce((s, r) => s + r.revenue, 0);

describe("複数の CSV", () => {
  it("同時に入れると合算する", async () => {
    const { files, sameFiles } = mergeFiles([], await load(amazon, rakuten));
    expect([total(files), makeDataset(files).sourceName, sameFiles]).toEqual([4000, "amazon.csv・rakuten.csv", []]);
  });
  it("順に足しても同じ額", async () => {
    const first = mergeFiles([], await load(amazon)).files;
    expect(total(mergeFiles(first, await load(rakuten)).files)).toBe(4000);
  });
  it("入れ替えると、後の物だけになる", async () => {
    expect(total(mergeFiles([], await load(rakuten)).files)).toBe(3000);
  });
  it("同じファイルは2回数えない（同時・順番・名前違い・金額や日付の書き方違い）", async () => {
    const copy = file("amazon (1).csv", '2026/7/1,Amazon,A,紅茶,食品,1,"1,000","¥1,000"\n');
    expect(mergeFiles([], await load(amazon, copy))).toMatchObject({ files: [{ name: "amazon.csv" }], sameFiles: [{ name: "amazon (1).csv", skipped: [] }] });
    const first = mergeFiles([], await load(amazon)).files;
    const again = mergeFiles(first, await load(amazon, rakuten));
    expect([total(again.files), again.sameFiles]).toEqual([4000, [{ name: "amazon.csv", skipped: [] }]]);
  });
  it("読めた行が同じでも、片方にだけある読めない行は知らせる", async () => {
    const more = file("more.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000\n2026-07-01,Amazon,A,紅茶,食品,1,1000,九千円\n");
    const { files, sameFiles } = mergeFiles([], await load(amazon, more));
    expect([total(files), sameFiles]).toEqual([1000, [{ name: "more.csv", skipped: [{ line: 3, reason: "売上が読めません「九千円」" }] }]]);
  });
  it("期間の重なるファイルは、額を変えずに知らせる", async () => {
    const longer = file("july.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000\n2026-07-02,Amazon,A,紅茶,食品,1,500,500\n");
    const { files } = mergeFiles([], await load(amazon, longer));
    expect([total(files), overlaps(files)]).toEqual([2500, ["amazon.csvとjuly.csvに、同じ行が1行あります。両方を数えています。期間が重なっていないか確かめてください。"]]);
    expect(overlaps(mergeFiles([], await load(amazon, rakuten)).files)).toEqual([]);
    // 同じ日に同じ物が1件ずつ売れただけなら、知らせない
    const rows = (p: string) => Array.from({ length: 5 }, (_, i) => `2026-07-0${i + 1},Amazon,A,${p},食品,1,1000,1000\n`).join("") + "2026-07-09,Amazon,A,水,食品,1,100,100\n";
    expect(overlaps(mergeFiles([], await load(file("a.csv", rows("紅茶")), file("b.csv", rows("緑茶")))).files)).toEqual([]);
  });
  it("月のうち数日だけの重なりも知らせる", async () => {
    const day = (from: number, to: number, month = "07") => Array.from({ length: to - from + 1 }, (_, i) => `2026-${month}-${String(from + i).padStart(2, "0")},Amazon,A,紅茶,食品,1,1000,1000\n`).join("");
    const july = file("7月.csv", day(1, 31));
    for (const from of [18, 25, 31]) {
      const { files } = mergeFiles([], await load(july, file("8月.csv", day(from, 31) + day(1, 31, "08"))));
      expect(overlaps(files, "足すと両方を数えます。")).toEqual([`7月.csvと8月.csvに、同じ行が${32 - from}行あります。足すと両方を数えます。`]);
    }
    expect(overlaps(mergeFiles([], await load(july, file("8月.csv", day(1, 31, "08")))).files)).toEqual([]);
  });
  it("名前が同じでも中身が違えば両方数える", async () => {
    const other = { ...rakuten, name: "amazon.csv" };
    expect(total(mergeFiles([], await load(amazon, other)).files)).toBe(4000);
  });
  it("1つでも読めないファイルがあれば、どれも入れずに訳を返す", async () => {
    const r = await readSalesFiles([amazon, file("bad.csv", "x\n", "a\n"), file("goukei.csv", "合計,,,,,,,1000\n"), file("kara.csv", "", "")]);
    expect(r).toEqual({
      ok: false,
      errors: [
        "bad.csv：「日付」「チャネル」「商品名」「数量」「単価」の列が見つかりません。1行目の見出しは「a」でした。",
        "goukei.csv：集計できる行がありませんでした。2行目：日付が読めません「合計」",
        "kara.csv：ファイルが空です。",
      ],
    });
  });
  it("ファイル名は3つまで並べる", () => {
    expect([fileNames(["a", "b", "c"]), fileNames(["a", "b", "c", "d", "e"])]).toEqual(["a・b・c", "a・b・c ほか2件"]);
  });
  it("見本は自分の CSV と分ける", async () => {
    expect([isSample(makeDataset([{ name: SAMPLE_NAME, rows: [], skipped: [] }])), isSample(makeDataset(await load(amazon)))]).toEqual([true, false]);
  });
});

describe("ブラウザへの保存", () => {
  function fakeStorage(limit = Infinity) {
    const data = new Map<string, string>([["sales-report-app:dataset", "前の版の中身"], ["sales-report-app:dataset:v3", "前の版の中身"], ["sales-report-app:dataset:v2", "前の版の中身"]]);
    const s = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (v.length > limit) throw new DOMException("full", "QuotaExceededError");
        data.set(k, v);
      },
      removeItem: (k: string) => void data.delete(k),
    };
    return { get: () => s, data };
  }
  it("保存して読み直すと同じ物が出る（飛ばした行の知らせも）", async () => {
    const st = fakeStorage();
    const d = makeDataset(await load(amazon, file("r.csv", "合計,,,,,,,1\n2026-07-02,楽天,B,豆,食品,1,5,5\n")), [{ name: "x.csv", skipped: [{ line: 2, reason: "日付が空です" }] }]);
    expect(writeStored(st.get, d)).toBe(true);
    expect(readStored(st.get)).toEqual(d);
    expect([...st.data.keys()]).toEqual(["sales-report-app:dataset:v4"]); // 読み違えた額が残る前の版は引き継がない
  });
  it("入りきらない時は false を返し、前の CSV を残さない", async () => {
    const st = fakeStorage(600);
    expect(writeStored(st.get, makeDataset(await load(amazon)))).toBe(true);
    const big = file("big.csv", "2026-07-01,Amazon,A,紅茶,食品,1,1000,1000\n".repeat(50));
    expect(writeStored(st.get, makeDataset(await load(big)))).toBe(false);
    expect(readStored(st.get)).toBeNull();
  });
  it("壊れた中身・保存の使えないブラウザでも落ちない", () => {
    const st = fakeStorage();
    const good = { name: "a.csv", rows: [{ date: "2026-07-01", channel: "A", sku: "", productName: "紅茶", category: "食品", quantity: 1, unitPrice: 1, revenue: 1 }], skipped: [] };
    const read = (files: unknown, sameFiles: unknown = []) => {
      st.data.set("sales-report-app:dataset:v4", JSON.stringify({ files, sameFiles, loadedAt: "x" }));
      return readStored(st.get);
    };
    expect(read([good])).not.toBeNull();
    for (const files of [[{ name: "a" }], [], "x", [null], [{ ...good, rows: [] }], [{ ...good, rows: [null] }], [{ ...good, rows: [{ ...good.rows[0], date: 1 }] }], [{ ...good, rows: [{ ...good.rows[0], date: "2026-99-99" }] }], [{ ...good, skipped: "x" }]]) {
      expect(read(files)).toBeNull();
    }
    expect(read([good], ["前の版の形"])).toBeNull();
    st.data.set("sales-report-app:dataset:v4", "{");
    expect(readStored(st.get)).toBeNull();
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    expect([readStored(blocked), writeStored(blocked, null)]).toEqual([null, false]);
  });
});

describe("自分のCSVがある時に見本を開く", () => {
  const mine = makeDataset([{ name: "自分.csv", rows: [], skipped: [] }]);
  it("黙って入れ替えない。入れ替えると決めた時だけ入れ替える", async () => {
    vi.stubGlobal("fetch", async () => new Response("日付,チャネル,商品名,数量,単価\n2026-07-01,Amazon,紅茶,1,1000\n"));
    setDataset(mine);
    expect(await openSample()).toBeNull();
    expect(currentDataset()).toBe(mine);
    expect(await openSample(mine)).toBe(1);
    expect(isSample(currentDataset()!)).toBe(true);
    expect(await openSample()).toBe(1); // 見本から見本は聞かない
    setDataset(null);
    vi.unstubAllGlobals();
  });
});

describe("待つ間にデータが替わった時", () => {
  it("見本の返事が遅れて届いても、先に入れた自分のCSVを上書きしない", async () => {
    let reply = undefined as unknown as (r: Response) => void;
    vi.stubGlobal("fetch", () => new Promise<Response>((r) => (reply = r)));
    const opening = openSample();
    const mine = makeDataset([{ name: "自分.csv", rows: [], skipped: [] }]);
    setDataset(mine);
    reply(new Response("日付,チャネル,商品名,数量,単価\n2026-07-01,Amazon,紅茶,1,1000\n"));
    await opening;
    expect(currentDataset()).toBe(mine);
    vi.unstubAllGlobals();
  });
});

describe("ファイルを開けない時", () => {
  it("ブラウザの英語のエラーは出さず、日本語で訳を返す", async () => {
    const folder = { name: "売上フォルダ", arrayBuffer: async () => Promise.reject(new DOMException("The requested file could not be read.", "NotReadableError")) };
    expect(await readSalesFiles([folder])).toEqual({
      ok: false,
      errors: ["売上フォルダ：ファイルを開けませんでした。フォルダではなく、CSVのファイルを選んでください。"],
    });
  });
});
