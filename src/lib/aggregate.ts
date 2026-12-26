import type { SalesRow } from "./types";

export type MonthlyAggregate = {
  month: string;
  revenue: number;
  quantity: number;
  orderCount: number;
};

export type ChannelAggregate = {
  channel: string;
  revenue: number;
  quantity: number;
  /** 売上がプラスのチャネルの合計に占める割合。0〜1（売上がマイナスのチャネルは null） */
  share: number | null;
};

export type ProductAggregate = {
  /** 束ねた鍵（productKeys） */
  key: string;
  /** 商品コード。CSV に無ければ空 */
  sku: string;
  productName: string;
  /** 文の中で使う名前。並びの中に同じ名前がある時だけ、商品コードを付ける */
  label: string;
  category: string;
  revenue: number;
  quantity: number;
};

export type DailyAggregate = {
  date: string;
  revenue: number;
};

export function getMonth(date: string): string {
  return date.slice(0, 7);
}

export function sortByMonth(months: string[]): string[] {
  return [...months].sort();
}

export function aggregateByMonth(rows: SalesRow[]): MonthlyAggregate[] {
  const map = new Map<string, MonthlyAggregate>();
  for (const r of rows) {
    const month = getMonth(r.date);
    const cur = map.get(month) ?? { month, revenue: 0, quantity: 0, orderCount: 0 };
    cur.revenue += r.revenue;
    cur.quantity += r.quantity;
    cur.orderCount += 1;
    map.set(month, cur);
  }
  return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
}

/** グラフの点の上限（50年分の月）。年の書き違いで何万個も並ぶ時は、間を埋めない */
const MAX_POINTS = 600;

/** 月別の折れ線に渡す形。最初の月から最後の月まで、売上の無い月も 0 で並べる（間が詰まると、続けて売れたように見える） */
export function monthlyTrend(rows: SalesRow[]): Pick<MonthlyAggregate, "month" | "revenue">[] {
  const months = aggregateByMonth(rows);
  if (months.length === 0) return [];
  const revenue = new Map(months.map((m) => [m.month, m.revenue]));
  const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;
  const [first, last] = [index(months[0].month), index(months[months.length - 1].month)];
  if (last - first >= MAX_POINTS) return months;
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const month = `${Math.floor((first + i) / 12)}-${String(((first + i) % 12) + 1).padStart(2, "0")}`;
    return { month, revenue: revenue.get(month) ?? 0 };
  });
}

/** 日別の折れ線に渡す形。その月の1日から末日まで、売上の無い日も 0 で並べる。データの始まる前と終わった後の日は出さない */
export function dailyTrend(rows: SalesRow[], month: string): DailyAggregate[] {
  const dates = rows.map((r) => r.date);
  const [first, last] = dates.reduce(([a, b], d) => [d < a ? d : a, d > b ? d : b], [dates[0], dates[0]]);
  const revenue = new Map(aggregateByDay(filterByMonth(rows, month)).map((d) => [d.date, d.revenue]));
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)
    .filter((date) => date >= first && date <= last)
    .map((date) => ({ date, revenue: revenue.get(date) ?? 0 }));
}

/** チャネル名の大文字と小文字・全角と半角・空白の違いは、同じチャネルと見る（商品名と同じ比べ方） */
export function aggregateByChannel(rows: SalesRow[]): ChannelAggregate[] {
  const map = new Map<string, ChannelAggregate>();
  for (const r of rows) {
    const key = fold(r.channel);
    const cur = map.get(key) ?? { channel: r.channel, revenue: 0, quantity: 0, share: null };
    cur.revenue += r.revenue;
    cur.quantity += r.quantity;
    map.set(key, cur);
  }
  const list = Array.from(map.values());
  // マイナスのチャネルを引いた合計で割ると、ほかが100%を越える
  const total = list.reduce((s, c) => s + Math.max(0, c.revenue), 0);
  for (const c of list) c.share = c.revenue < 0 ? null : Math.round(total) > 0 ? c.revenue / total : 0;
  return list.sort((a, b) => b.revenue - a.revenue);
}

const NO_CODE = "コードなし";

/** 全角と半角・大文字と小文字・空白の違いは、同じ字と見る */
const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

/**
 * 商品を束ねる鍵。どれを同じ商品と見るかは、ここ1か所で決める。
 *   商品コード（SKU）と商品名の両方が同じ → 同じ商品
 *   コードの無い行 → 同じ名前の商品のコードが1つだけなら、その商品。ほかは名前だけで束ねる
 * コードだけだと、店どうしでコードが重なった別の商品が混ざる。名前だけだと、サイズ違いが混ざる。
 * 分けた物が本当は同じ商品（名前の書き違い）かもしれない時は、lookAlikes で画面に出す。
 */
function productKeys(rows: SalesRow[]) {
  const folded = new Map<string, string>();
  const f = (s: string) => {
    let v = folded.get(s);
    if (v === undefined) folded.set(s, (v = fold(s)));
    return v;
  };
  const codesOf = new Map<string, Set<string>>();
  for (const r of rows) {
    const name = f(r.productName);
    if (!codesOf.has(name)) codesOf.set(name, new Set());
    if (f(r.sku)) codesOf.get(name)!.add(f(r.sku));
  }
  return (r: SalesRow) => {
    const name = f(r.productName);
    const codes = codesOf.get(name)!;
    const code = f(r.sku) || (codes.size === 1 ? [...codes][0] : "");
    return { key: JSON.stringify([code, name]), code, name };
  };
}

/** 別の商品として数えたが、同じ商品かもしれない物（コードだけ同じ・名前だけ同じ）。「1001：紅茶／Tシャツ」の形 */
export function lookAlikes(rows: SalesRow[]): { sameCode: string[]; sameName: string[] } {
  const keyOf = productKeys(rows);
  const byCode = new Map<string, Map<string, string>>();
  const byName = new Map<string, Map<string, string>>();
  const put = (map: typeof byCode, group: string, title: string, id: string, shown: string) => {
    if (!map.has(group)) map.set(group, new Map([["", title]]));
    if (!map.get(group)!.has(`:${id}`)) map.get(group)!.set(`:${id}`, shown);
  };
  for (const r of rows) {
    const { code, name } = keyOf(r);
    if (code) put(byCode, code, r.sku || code, name, r.productName);
    put(byName, name, r.productName, code, r.sku || code || NO_CODE);
  }
  const found = (map: typeof byCode) =>
    [...map.values()].filter((m) => m.size > 2).map(([...m]) => `${m[0][1]}：${m.slice(1).map(([, shown]) => shown).join("／")}`);
  return { sameCode: found(byCode), sameName: found(byName) };
}

export function aggregateByProduct(rows: SalesRow[], limit = 10): ProductAggregate[] {
  const keyOf = productKeys(rows);
  const map = new Map<string, ProductAggregate>();
  for (const r of rows) {
    const { key } = keyOf(r);
    const cur = map.get(key) ?? {
      key,
      sku: r.sku,
      productName: r.productName,
      label: r.productName,
      category: r.category,
      revenue: 0,
      quantity: 0,
    };
    cur.revenue += r.revenue;
    cur.quantity += r.quantity;
    cur.sku ||= r.sku;
    map.set(key, cur);
  }
  const top = Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
  const count = new Map<string, number>();
  for (const p of top) count.set(fold(p.productName), (count.get(fold(p.productName)) ?? 0) + 1);
  for (const p of top) if (count.get(fold(p.productName))! > 1) p.label = `${p.productName}（${p.sku || NO_CODE}）`;
  return top;
}

export function aggregateByDay(rows: SalesRow[]): DailyAggregate[] {
  const map = new Map<string, DailyAggregate>();
  for (const r of rows) {
    const cur = map.get(r.date) ?? { date: r.date, revenue: 0 };
    cur.revenue += r.revenue;
    map.set(r.date, cur);
  }
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function filterByMonth(rows: SalesRow[], month: string): SalesRow[] {
  return rows.filter((r) => getMonth(r.date) === month);
}

export function listMonths(rows: SalesRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) set.add(getMonth(r.date));
  return sortByMonth(Array.from(set));
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function previousYearSameMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y - 1}-${String(m).padStart(2, "0")}`;
}

export type ComparisonStat = {
  current: number;
  previous: number;
  /** 比べる月の行があるか（返品だけで 0 円以下の月と、データの無い月を分ける） */
  hasPrevious: boolean;
  delta: number;
  deltaRate: number | null;
};

export function compareTotals(rows: SalesRow[], month: string): {
  total: number;
  vsPrevMonth: ComparisonStat;
  vsPrevYear: ComparisonStat;
} {
  const sum = (list: SalesRow[]) => list.reduce((s, r) => s + r.revenue, 0);
  const current = sum(filterByMonth(rows, month));
  const stat = (prevMonth: string): ComparisonStat => {
    const prevRows = filterByMonth(rows, prevMonth);
    const previous = sum(prevRows);
    return {
      current,
      previous,
      hasPrevious: prevRows.length > 0,
      delta: current - previous,
      deltaRate: Math.round(previous) > 0 ? (current - previous) / previous : null,
    };
  };
  return {
    total: current,
    vsPrevMonth: stat(previousMonth(month)),
    vsPrevYear: stat(previousYearSameMonth(month)),
  };
}

export function formatYen(n: number): string {
  return `¥${(Math.round(n) || 0).toLocaleString("ja-JP")}`; // 「|| 0」＝-0.4 を「¥-0」と出さない
}

/** グラフの縦の目盛り。1本の軸の単位は、いちばん大きい額（largest）で1つに決める＝「5,500」と「11k」を混ぜん */
export function formatAxisYen(v: number, largest: number): string {
  const [size, unit] = AXIS_UNITS.find(([size]) => largest >= size * (size === 10_000 ? 10 : 1)) ?? [1, ""];
  return v === 0 ? "0" : `${(v / size).toLocaleString("ja-JP", { maximumFractionDigits: 5 })}${unit}`;
}
const AXIS_UNITS: [number, string][] = [[1_000_000_000_000, "兆"], [100_000_000, "億"], [10_000, "万"]]; // 万は10万円から

export function formatPercent(n: number | null): string {
  if (n === null) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${(n * 100).toFixed(1)}%`;
}

/** 前の月・前の年との比べ。「+10.9%（前月: ¥11,250,000）」。比べる月の行が無い時は、0円ではなくデータなしと書く */
export function formatCompare(s: Pick<ComparisonStat, "previous" | "hasPrevious" | "deltaRate">, label: "前月" | "前年同月"): string {
  return s.hasPrevious ? `${formatPercent(s.deltaRate)}（${label}: ${formatYen(s.previous)}）` : `${label}のデータなし`;
}

/** チャネルのシェア。出せない時（売上がマイナス）は — */
export function formatShare(n: number | null): string {
  return n === null ? "—" : `${(n * 100).toFixed(1)}%`;
}

export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y}年${m}月`;
}
