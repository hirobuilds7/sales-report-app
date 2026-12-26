"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, FileSpreadsheet, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { fileNames, makeDataset, mergeFiles, overlaps, ownFiles } from "@/lib/dataset";
import { openSample } from "@/lib/open-sample";
import { readSalesFiles } from "@/lib/read-files";
import { setDataset, useDataset } from "@/lib/store";
import type { SalesDataset, SalesFile } from "@/lib/types";

type Status =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; messages: string[] }
  /** もう自分のCSVが入っている＝足すか入れ替えるかを選んでもらう */
  | { kind: "ask"; files: SalesFile[] }
  /** 自分のCSVが入っている時に見本を開こうとした＝入れ替えてよいかを聞く */
  | { kind: "ask-sample" }
  | { kind: "success"; rows: number };

export default function CsvDropzone() {
  const router = useRouter();
  const { dataset } = useDataset();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [dragOver, setDragOver] = useState(false);
  // 見本は「入っている物」に数えない（自分のCSVを見本に足す事はない）
  const own = ownFiles(dataset);

  const finish = (rows: number) => {
    setStatus({ kind: "success", rows });
    setTimeout(() => router.push("/dashboard"), 400);
  };

  const commit = (current: SalesFile[], incoming: SalesFile[]) => {
    const { files, sameFiles } = mergeFiles(current, incoming);
    const next = makeDataset(files, sameFiles);
    setDataset(next);
    finish(next.rows.length);
  };

  const handleFiles = async (list: File[]) => {
    if (list.length === 0 || status.kind === "loading") return;
    setStatus({ kind: "loading" });
    const result = await readSalesFiles(list);
    if (!result.ok) {
      const rest = own.length > 0 ? "いま入っているデータはそのままです。" : "まだ何も読み込んでいません。";
      const again = list.length > 1 ? "このファイルを直すか外して、もう一度入れてください。" : "";
      setStatus({ kind: "error", messages: [...result.errors, rest + again] });
    } else if (own.length > 0) {
      setStatus({ kind: "ask", files: result.files });
    } else {
      commit([], result.files);
    }
  };

  const loadSample = async (replace: SalesDataset | null = null) => {
    setStatus({ kind: "loading" });
    try {
      const rows = await openSample(replace);
      if (rows === null) setStatus({ kind: "ask-sample" });
      else finish(rows);
    } catch {
      setStatus({ kind: "error", messages: ["サンプルを読み込めませんでした。もう一度押してください。"] });
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => loadSample()}
          disabled={status.kind === "loading"}
          className="group rounded-xl bg-blue-600 px-5 py-4 text-left text-white shadow-sm hover:bg-blue-700 transition-colors disabled:opacity-60"
        >
          <div className="flex items-center gap-2 text-sm font-medium opacity-90">
            <FileSpreadsheet className="h-4 w-4" />
            まずは触ってみる
          </div>
          <div className="mt-1 text-lg font-semibold">サンプルデータで開く</div>
          <div className="mt-1 text-xs">
            小売EC・3チャネル × 24か月のサンプル売上を即読み込み
          </div>
        </button>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFiles(Array.from(e.dataTransfer.files));
          }}
          className={[
            "relative rounded-xl border-2 border-dashed px-5 py-4 cursor-pointer transition-colors focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-300",
            dragOver
              ? "border-blue-500 bg-blue-50"
              : "border-slate-300 bg-white hover:border-slate-400",
          ].join(" ")}
        >
          <input
            type="file"
            multiple
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              handleFiles(Array.from(e.target.files ?? []));
              e.target.value = ""; // 同じファイルをもう一度選んでも動くように
            }}
          />
          <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <Upload className="h-4 w-4" />
            自社のデータで試す
          </div>
          <div className="mt-1 text-lg font-semibold text-slate-900">CSVをドロップ／選択</div>
          <div className="mt-1 text-xs text-slate-500">
            日付・チャネル・商品名・数量・単価の列があればOK。<span className="inline-block">複数まとめて入れられます</span>
          </div>
        </label>
      </div>

      {status.kind === "idle" && own.length > 0 && (
        <p className="text-sm text-slate-600">
          いま {fileNames(own.map((f) => f.name))} が入っています。続けてCSVを入れると、足すか入れ替えるかを選べます。
        </p>
      )}
      {status.kind === "ask" && (
        <AskHowToAdd
          own={own}
          incoming={status.files}
          onAdd={() => commit(own, status.files)}
          onReplace={() => commit([], status.files)}
          onCancel={() => setStatus({ kind: "idle" })}
        />
      )}
      {status.kind === "ask-sample" && (
        <Ask label="サンプルを開く前の確認">
          <p className="break-words font-semibold text-slate-900">
            サンプルを開くと、いまの {fileNames(own.map((f) => f.name))} と入れ替わります
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={() => loadSample(dataset)} className={PLAIN}>
              サンプルに入れ替える
            </button>
            <button type="button" onClick={() => setStatus({ kind: "idle" })} className={PLAIN}>
              やめる
            </button>
          </div>
        </Ask>
      )}
      {status.kind === "loading" && (
        <p className="flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          読み込み中…
        </p>
      )}
      {status.kind === "success" && (
        <p className="flex items-center gap-2 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" />
          {status.rows.toLocaleString()}行 読み込み完了。ダッシュボードへ移動します…
        </p>
      )}
      {status.kind === "error" && (
        <p className="flex items-start gap-2 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span className="min-w-0 space-y-1 break-words">
            {status.messages.map((m, i) => (
              <span key={i} className="block">
                {m}
              </span>
            ))}
          </span>
        </p>
      )}
    </div>
  );
}

/** スマホで「AIに相談する」のボタンに隠れんよう、出た時に画面の真ん中へ */
const showInMiddle = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

const BUTTON = "rounded-md border px-4 py-2 text-sm font-medium";
export const PLAIN = `${BUTTON} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

export function Ask({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div ref={showInMiddle} role="alertdialog" aria-label={label} className="space-y-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-slate-700">
      {children}
    </div>
  );
}

const TWICE = "足すと両方を数えます。期間が重なっていないか確かめてください。";

function AskHowToAdd({
  own,
  incoming,
  onAdd,
  onReplace,
  onCancel,
}: {
  own: SalesFile[];
  incoming: SalesFile[];
  onAdd: () => void;
  onReplace: () => void;
  onCancel: () => void;
}) {
  const { files, sameFiles } = mergeFiles(own, incoming);
  const canAdd = files.length > own.length;
  // 名前だけ同じで中身が違う物（書き出し直した CSV など）は、足すと重なるかもしれないので知らせる
  const sameName = files.slice(own.length).filter((f) => own.some((o) => o.name === f.name));
  const same = fileNames(sameFiles.map((f) => f.name));
  const already = overlaps(own, TWICE);
  const overlapping = overlaps(files, TWICE).filter((t) => !already.includes(t));
  return (
    <Ask label="CSVの入れ方">
      <p className="break-words font-semibold text-slate-900">
        {canAdd
          ? `${fileNames(incoming.map((f) => f.name))} を、いまの ${fileNames(own.map((f) => f.name))} に足しますか？`
          : `${same} は、もう入っています`}
      </p>
      {sameFiles.length > 0 && (
        <p className="break-words">
          {canAdd ? `${same}は、同じ中身のファイルがもう入っています。` : "中身が同じです。"}
          二重には足しません。{!canAdd && "「入れ替える」を押すと、いま入れた物だけになります。"}
        </p>
      )}
      {sameFiles.filter((f) => f.skipped.length > 0).map((f) => (
        <p key={f.name} className="break-words">
          {f.name}には、読めない行が{f.skipped.length.toLocaleString()}行あります（{f.skipped[0].line}行目：{f.skipped[0].reason}）。
        </p>
      ))}
      {sameName.length > 0 && (
        <p className="break-words">
          {fileNames(sameName.map((f) => f.name))}は、名前が同じで中身が違うファイルがもう入っています。足すと両方を数えます。
        </p>
      )}
      {overlapping.slice(0, 5).map((t) => (
        <p key={t} className="break-words">
          {t}
        </p>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        {canAdd && (
          <button type="button" onClick={onAdd} className={`${BUTTON} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}>
            足して合算する
          </button>
        )}
        <button type="button" onClick={onReplace} className={PLAIN}>
          入れ替える
        </button>
        <button type="button" onClick={onCancel} className={PLAIN}>
          やめる
        </button>
      </div>
    </Ask>
  );
}
