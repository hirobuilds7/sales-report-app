"use client";

import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";
import { alikeTitle, noticesOf, skippedTitle } from "@/lib/notices";
import { useDataset } from "@/lib/store";

const FIRST = 5;
const MAX = 200;

/** 集計に入っていない物・売上の額の出し方・分けて数えた似た商品・保存できなかった事を、数字の上に出す。知らせる事が無ければ何も出さない */
export default function DataNotice() {
  const { dataset, saved } = useDataset();
  const { skipped, notes, same, sameCode, sameName } = useMemo(() => noticesOf(dataset), [dataset]);
  if (!dataset) return null;
  if (skipped.length === 0 && notes.length === 0 && !same && sameCode.length === 0 && sameName.length === 0 && saved) return null;

  const list = (items: string[]) => (
    <ul className="mt-1 space-y-0.5 text-xs">
      {items.map((s, i) => (
        <li key={i} className="break-words">
          {s}
        </li>
      ))}
    </ul>
  );

  const alike = (items: string[], what: "sameCode" | "sameName") =>
    items.length > 0 && (
      <details>
        <summary className="cursor-pointer">
          {alikeTitle(what, items.length)}<span className="text-xs underline">中身を見る</span>
        </summary>
        {list(items.slice(0, MAX))}
        {items.length > MAX && <p className="mt-1 text-xs">ほか{(items.length - MAX).toLocaleString()}組</p>}
      </details>
    );

  return (
    <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-2">
        {skipped.length > 0 && (
          <div>
            <p className="font-semibold">
              {skippedTitle(skipped.length)}
            </p>
            {list(skipped.slice(0, FIRST))}
            {skipped.length > FIRST && (
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer underline">残り{(skipped.length - FIRST).toLocaleString()}行を見る</summary>
                {list(skipped.slice(FIRST, MAX))}
                {skipped.length > MAX && <p className="mt-1">ほか{(skipped.length - MAX).toLocaleString()}行</p>}
              </details>
            )}
          </div>
        )}
        {notes.slice(0, FIRST).map((n) => (
          <p key={n} className="break-words">
            {n}
          </p>
        ))}
        {notes.length > FIRST && (
          <details className="text-xs">
            <summary className="cursor-pointer underline">残り{notes.length - FIRST}件を見る</summary>
            {list(notes.slice(FIRST, MAX))}
          </details>
        )}
        {same && <p>{same}</p>}
        {alike(sameCode, "sameCode")}
        {alike(sameName, "sameName")}
        {!saved && (
          <p>
            データが大きいなどの理由で、このブラウザに保存できませんでした。ページを読み直すと消えるので、その時はもう一度CSVを入れてください。
          </p>
        )}
      </div>
    </div>
  );
}
