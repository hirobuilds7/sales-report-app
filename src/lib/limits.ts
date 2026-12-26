/** 定数の置き場。制限値を変えるときはここだけ触る */
export const LIMITS = {
  /** AI が黙ったままの時に、サーバーが待つ長さ。画面の側はこれより長く待つ */
  AI_WAIT_MS: 30_000,
  SCREEN_WAIT_MS: 45_000,
  /** 同一 IP：1分あたりの AI API 呼び出し回数 */
  IP_PER_MINUTE: 10,
  /** 同一 IP：1日あたりの AI API 呼び出し回数 */
  IP_PER_DAY: 50,
  /** デモ全体：1日あたりの AI API 呼び出し回数（利用料の上限になる） */
  GLOBAL_PER_DAY: 300,
  /** 1メッセージ（ユーザー入力）の最大文字数 */
  MAX_INPUT_CHARS: 2000,
  /** チャット履歴として受け付ける最大メッセージ数 */
  MAX_HISTORY_MESSAGES: 20,
  /** AI 側の発話として受け付ける最大文字数（max_tokens 1200 の実測を超える余裕を持たす） */
  MAX_ASSISTANT_CHARS: 8000,
  /** 1リクエストで受け付ける本文の合計文字数 */
  MAX_TOTAL_CHARS: 30000,
  /** 1リクエストの本文の最大バイト数（上の字数を全部使い切っても収まる大きさ） */
  MAX_BODY_BYTES: 200_000,
  /** 文脈データ（ContextPack / 月次データ）の配列上限＝プロンプト肥大＝トークン代の防波堤 */
  MAX_CONTEXT_MONTHS: 60,
  MAX_CONTEXT_CHANNELS: 30,
  MAX_CONTEXT_PRODUCTS: 20,
  /** 商品名・チャネル名など1項目あたりの最大文字数 */
  MAX_FIELD_CHARS: 120,
} as const;
