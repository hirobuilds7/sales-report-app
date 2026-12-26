"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageSquare, Send, Square, X, Sparkles, Loader2 } from "lucide-react";
import { CUT_OFF, historyToSend, type ChatEntry } from "@/lib/chat-history";
import { isSendKey, tooLong } from "@/lib/chat-input";
import { buildContextPack } from "@/lib/context-pack";
import { LIMITS } from "@/lib/limits";
import { useDataset } from "@/lib/store";
import type { SalesDataset } from "@/lib/types";

const CONNECTION_ERROR = "通信に失敗しました。つながりを確かめて、もう一度お送りください。";
const NO_ANSWER = "返事が届きませんでした。少し待ってから、もう一度お送りください。";
const STOPPED = "返事を止めました。";

// AI に渡す物（月ごとの合計・チャネルと商品TOP10の期間合計）で答えられる問いだけ
export const SUGGESTIONS = [
  "来月どう動くべき？",
  "いちばん売れている商品は？",
  "売上がいちばん落ちた月は？",
  "売上の小さいチャネルと打ち手は？",
];

export default function AiChatWidget() {
  const { dataset } = useDataset();
  // データが替わったら作り直す＝前のデータの会話を残さない・送らない
  return dataset && <Chat key={dataset.loadedAt} dataset={dataset} />;
}

function Chat({ dataset }: { dataset: SalesDataset }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const overLimit = tooLong(input);
  const stopper = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const context = useMemo(
    () => buildContextPack(dataset.rows, dataset.sourceName),
    [dataset],
  );

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (sending || !question || tooLong(question)) return;
      const setAnswer = (content: string, failed = false) => {
        setMessages((prev) => [...prev.slice(0, -1), { role: "assistant", content, failed }]);
        if (failed) setInput(text); // 書いた文を欄に戻す＝もう一度送れる
      };
      setMessages([...messages, { role: "user", content: question }, { role: "assistant", content: "" }]);
      setInput("");
      setSending(true);
      const waiting = new AbortController();
      stopper.current = waiting;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const wait = () => {
        clearTimeout(timer);
        timer = setTimeout(() => waiting.abort(NO_ANSWER), LIMITS.SCREEN_WAIT_MS);
      };
      let acc = "";
      try {
        wait();
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: historyToSend(messages, question), context }),
          signal: waiting.signal,
        });
        if (!res.ok || !res.body) {
          // 回数制限・長すぎ・AI の失敗は、サーバーが日本語の本文を返す＝そのまま見せる
          const detail = (await res.text()).trim();
          setAnswer(/^[^<{]*[ぁ-ん]/.test(detail) ? detail : CONNECTION_ERROR, true);
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          wait();
          acc += decoder.decode(value, { stream: true });
          setAnswer(acc);
        }
        if (acc.endsWith(CUT_OFF)) setAnswer(acc, true);
      } catch {
        const why = waiting.signal.aborted ? String(waiting.signal.reason) : CONNECTION_ERROR;
        setAnswer(acc ? `${acc}\n\n（${why}）` : why, true);
      } finally {
        clearTimeout(timer);
        setSending(false);
      }
    },
    [context, messages, sending],
  );

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="AIに相談する"
          data-ai-chat
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-blue-700"
        >
          <Sparkles className="h-4 w-4" />
          AIに相談する
        </button>
      )}

      {open && (
        <div data-ai-chat className="fixed bottom-5 right-5 z-40 w-[min(420px,calc(100vw-2.5rem))] h-[min(560px,calc(100vh-4rem))] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <MessageSquare className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">売上アドバイザー</p>
                <p className="text-xs text-slate-500">入れた売上データをもとに答えます</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              aria-label="閉じる"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
            {messages.length === 0 && (
              <div className="text-sm text-slate-600 space-y-3">
                <p>
                  売上の集計をもとに、相談に答えます。
                </p>
                <p className="text-xs text-slate-500">
                  AIに送るのは、集計した数字、チャネル名、上位10品の商品名と分類（同じ名前の商品がある時は商品コードも）、ファイル名、ここに書いた文です。CSVの明細は送りません。
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                className={[
                  "max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap leading-relaxed",
                  m.role === "user"
                    ? "ml-auto w-fit bg-blue-600 text-white"
                    : "w-fit bg-slate-100 text-slate-800",
                ].join(" ")}
              >
                {m.content || (sending && i === messages.length - 1 ? (
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    考え中…
                  </span>
                ) : "")}
              </div>
            ))}
          </div>

          {overLimit && (
            <p role="alert" className="border-t border-slate-200 px-4 pt-2 text-xs text-red-700">
              {overLimit}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="border-t border-slate-200 px-3 py-3 flex items-end gap-2"
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (isSendKey(e)) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={1}
              placeholder="売上について聞いてみる…"
              className="flex-1 resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-300 max-h-32"
              disabled={sending}
            />
            {sending ? (
              // key を分ける＝同じボタンが type だけ「送信」に変わって、止めた手でもう一度送らないように
              <button
                key="stop"
                type="button"
                onClick={() => stopper.current?.abort(STOPPED)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                aria-label="返事を止める"
                title="返事を止める"
              >
                <Square className="h-4 w-4" />
              </button>
            ) : (
              <button
                key="send"
                type="submit"
                disabled={!input.trim() || overLimit !== null}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                aria-label="送信"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}
