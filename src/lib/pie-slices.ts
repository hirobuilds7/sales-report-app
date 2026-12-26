type Datum = { channel: string; revenue: number };

/** 色で見分けられる数 */
const MAX_SLICES = 6;

/**
 * 円グラフに描く物を決める（売上の多い順に受ける）。0以下は円に描けないので notDrawn に、
 * 多すぎる時は上位と「その他」にまとめて、まとめた中身を rest に返す。
 */
export function pieSlices(channels: Datum[]): { slices: Datum[]; rest: Datum[]; notDrawn: Datum[] } {
  const drawn = channels.filter((c) => c.revenue > 0);
  const notDrawn = channels.filter((c) => c.revenue <= 0);
  if (drawn.length <= MAX_SLICES) return { slices: drawn, rest: [], notDrawn };
  const rest = drawn.slice(MAX_SLICES - 1);
  const others = { channel: `その他（${rest.length}チャネル）`, revenue: rest.reduce((s, c) => s + c.revenue, 0) };
  return { slices: [...drawn.slice(0, MAX_SLICES - 1), others], rest, notDrawn };
}
