/** 自分で書いた日本語の一言だけをそのまま出す。ブラウザや部品の英語のエラーは、代わりの一言に替える */
export const japaneseOr = (e: unknown, fallback: string): string => (e instanceof Error && /[ぁ-ん]/.test(e.message) ? e.message : fallback);
