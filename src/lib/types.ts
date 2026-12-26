export type SalesRow = {
  /** 取り込みの時に YYYY-MM-DD へ揃える */
  date: string;
  channel: string;
  /** 商品コード。CSV に無ければ空 */
  sku: string;
  productName: string;
  category: string;
  quantity: number;
  unitPrice: number;
  /** 返品・値引きの行は 0 やマイナスになる */
  revenue: number;
};

/** 読み飛ばした行。line は Excel で開いた時の行番号（見出しが1行目） */
export type SkippedRow = { line: number; reason: string };

/** notes＝読めたが、額の出し方で知っておいてほしい事（売上の列が無い時など） */
export type SalesFile = { name: string; rows: SalesRow[]; skipped: SkippedRow[]; notes?: string[] };

/** skipped＝数えたファイルには無くて、こちらにだけある読めない行 */
export type SameFile = { name: string; skipped: SkippedRow[] };

export type SalesDataset = {
  files: SalesFile[];
  /** 読めた行が同じだったので数えなかったファイル */
  sameFiles: SameFile[];
  loadedAt: string;
  /** 全ファイルの行をつないだ物 */
  rows: SalesRow[];
  sourceName: string;
};
