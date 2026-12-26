"use client";

import { useState } from "react";
import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { openSample } from "@/lib/open-sample";

export default function EmptyDataset({ purpose }: { purpose: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-2xl px-6 py-20 text-center">
      <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <FileSpreadsheet className="h-7 w-7" />
      </div>
      <h2 className="mt-4 text-xl font-semibold text-slate-900">
        <span className="inline-block">まだCSVが</span>
        <span className="inline-block">読み込まれていません</span>
      </h2>
      <p className="mt-2 text-slate-600">
        {purpose}には売上データが必要です。<span className="inline-block">サンプルをここで開くか、</span><span className="inline-block">トップで自社のCSVを</span><span className="inline-block">読み込んでください。</span>
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => openSample().catch(() => setError("サンプルを読み込めませんでした。もう一度押してください。"))}
          className="rounded-md bg-blue-600 px-5 py-3 font-medium text-white hover:bg-blue-700"
        >
          サンプルデータで開く
        </button>
        <Link href="/" className="rounded-md border border-slate-300 px-5 py-3 font-medium text-slate-700 hover:bg-slate-100">
          自社のCSVを使う
        </Link>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    </div>
  );
}
