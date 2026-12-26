import Link from "next/link";
import { BarChart3 } from "lucide-react";

export default function Header() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-4 flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2 text-slate-900">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
            <BarChart3 className="h-5 w-5" />
          </span>
          <span className="font-semibold tracking-tight text-sm leading-tight sm:text-base">
            <span className="inline-block">売上レポート</span>
            <span className="inline-block">自動化</span>
          </span>
          <span className="ml-2 hidden sm:inline rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
            デモ
          </span>
        </Link>
        <nav className="flex items-center text-sm sm:gap-1 whitespace-nowrap shrink-0">
          <Link
            href="/dashboard"
            className="px-1.5 sm:px-3 py-2 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          >
            ダッシュボード
          </Link>
          <Link
            href="/report"
            className="px-1.5 sm:px-3 py-2 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          >
            月次レポート
          </Link>
        </nav>
      </div>
    </header>
  );
}
