import { LIMITS } from "./limits";

type Press = { key: string; shiftKey: boolean; keyCode: number; nativeEvent: { isComposing: boolean } };

/** Enter で送る。日本語の変換を決める Enter では送らない（Safari は変換を決めた Enter が isComposing=false・keyCode=229 で来る） */
export const isSendKey = (e: Press): boolean =>
  e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229;

/** 長すぎて送れない時の一言（送る前に出す＝書いた文は欄に残る） */
export function tooLong(text: string): string | null {
  const [n, max] = [text.trim().length, LIMITS.MAX_INPUT_CHARS];
  return n > max ? `${n.toLocaleString("ja-JP")}文字あります。${max.toLocaleString("ja-JP")}文字までに短くすると送れます。` : null;
}
