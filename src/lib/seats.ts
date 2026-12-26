/**
 * 回数の席取り（読んでから書くまでを同期の1回で済ませる＝間に await を挟まない）
 * ------------------------------------------------------------------
 * 2026-12-24＝前は「数を読む → await → 足して書く」だったので、並べて呼ぶと全部が同じ古い数を読んで通った。
 * 手元の Node（メモリ）と Workers（Durable Object の SQLite）で、同じこの関数を使う。
 */
export type Seat = {
  /** 数える枠（枠の名前|単位|始まりの時刻） */
  key: string;
  limit: number;
  /** この枠が終わる時刻（ms）＝過ぎたら捨ててよい */
  resetAt: number;
};

export type SeatStore = {
  get(key: string): number;
  set(key: string, count: number, resetAt: number): void;
};

/** 全部の枠に空きがあれば1つずつ取って -1。1つでも埋まっていれば何も取らず、その枠の番号を返す */
export function takeSeats(store: SeatStore, seats: Seat[]): number {
  const counts = seats.map((s) => store.get(s.key));
  const full = seats.findIndex((s, i) => counts[i] >= s.limit);
  if (full < 0) seats.forEach((s, i) => store.set(s.key, counts[i] + 1, s.resetAt));
  return full;
}
