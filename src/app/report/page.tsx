"use client";

import { useMemo, useState } from "react";
import { useDataset } from "@/lib/store";
import DataNotice from "@/components/DataNotice";
import EmptyDataset from "@/components/EmptyDataset";
import { MetricCard, CompareCard } from "@/components/StatCard";
import RevenueTrendChart from "@/components/charts/RevenueTrendChart";
import Words from "@/components/Words";
import {
  aggregateByChannel,
  aggregateByProduct,
  compareTotals,
  dailyTrend,
  filterByMonth,
  formatMonth,
  formatShare,
  formatYen,
  listMonths,
} from "@/lib/aggregate";
import { noticeLines } from "@/lib/notices";
import { buildMonthlyReportText } from "@/lib/report-text";
import { requestSummary, type SummaryState } from "@/lib/summary";
import type { SalesDataset } from "@/lib/types";
import { Download, Sparkles, Loader2 } from "lucide-react";

export default function ReportPage() {
  const { dataset, loaded } = useDataset();
  if (!loaded) return null;
  if (!dataset) return <EmptyDataset purpose="月次レポート" />;
  return <Report key={dataset.loadedAt} dataset={dataset} />;
}

function Report({ dataset }: { dataset: SalesDataset }) {
  const months = useMemo(() => listMonths(dataset.rows), [dataset]);
  const [month, setMonth] = useState(months[months.length - 1]);
  // 要約は月ごとに持つ＝待っている間に月を替えても、別の月の所には出ない
  const [summaries, setSummaries] = useState<Record<string, SummaryState>>({});
  const summary = summaries[month] ?? {};

  const view = useMemo(() => {
    const monthRows = filterByMonth(dataset.rows, month);
    const totals = compareTotals(dataset.rows, month);
    const channels = aggregateByChannel(monthRows);
    const products = aggregateByProduct(monthRows, 10);
    const daily = dailyTrend(dataset.rows, month);
    const orderCount = monthRows.length;
    const avgOrder = orderCount > 0 ? totals.total / orderCount : 0;
    return { totals, channels, products, daily, orderCount, avgOrder };
  }, [dataset, month]);

  const generateSummary = () =>
    requestSummary(dataset.rows, month, (m, change) =>
      setSummaries((prev) => ({ ...prev, [m]: { ...prev[m], ...change } })),
    );

  function downloadText() {
    const text = buildMonthlyReportText(dataset.rows, month, { summary, notices: noticeLines(dataset), sourceName: dataset.sourceName });
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `売上レポート_${month}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // 幅は決めておく＝データの中身（字の長さ）で頁の幅が変わらないように
  return (
    <div className="mx-auto w-full max-w-[822px] px-6 pt-8 pb-24 space-y-8 lg:max-w-[876px]">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-blue-700">経営者向け月次サマリ</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            {formatMonth(month)} 売上レポート
          </h1>
          <p className="mt-1 text-sm text-slate-500 wrap-anywhere">データソース: <span className="inline-block max-w-full">{dataset.sourceName}</span></p>
        </div>
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <select
            aria-label="月を選ぶ"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={downloadText}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Download className="h-4 w-4" />
            テキストで保存
          </button>
        </div>
      </div>

      <DataNotice />

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard label="売上合計" value={formatYen(view.totals.total)} emphasis />
        <CompareCard label="前月比" stat={view.totals.vsPrevMonth} />
        <CompareCard label="前年同月比" stat={view.totals.vsPrevYear} />
        <MetricCard
          label="売上の件数 / 1件の平均"
          value={`${view.orderCount.toLocaleString()}件`}
          hint={`平均: ${formatYen(view.avgOrder)}`}
        />
      </section>

      <section className="rounded-xl border border-blue-200 bg-blue-50/50 p-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-blue-700" />
            AI要約コメント
          </h2>
          {summary.text ? (
            <button
              type="button"
              onClick={generateSummary}
              disabled={summary.loading}
              className="text-xs text-blue-700 hover:underline disabled:opacity-50"
            >
              {summary.loading ? "作り直しています…" : "再生成"}
            </button>
          ) : (
            <button
              type="button"
              onClick={generateSummary}
              disabled={summary.loading}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {summary.loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              AIで要約を生成
            </button>
          )}
        </div>
        {summary.text && (
          <p className="mt-3 whitespace-pre-wrap text-sm text-slate-800 leading-relaxed">
            {summary.text}
          </p>
        )}
        {summary.note && <p className="mt-2 text-xs text-slate-600">{summary.note}</p>}
        {summary.error && <p className="mt-3 text-sm text-red-700">{summary.error}</p>}
        {summary.text || summary.error ? null : summary.loading ? (
          <p className="mt-3 text-sm text-slate-500">分析中…</p>
        ) : (
          <p className="mt-3 text-sm text-slate-600">
            ボタンを押すと、この月の数字（売上・前月比・チャネル別・商品TOP）をもとに、Claudeが3〜4文で要約します。
          </p>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">日別売上推移</h2>
        <p className="text-xs text-slate-500">{formatMonth(month)}内の日次の動き</p>
        <div className="mt-2">
          <RevenueTrendChart
            unit="日"
            data={view.daily.map((d) => ({
              label: d.date.slice(-2) + "日",
              revenue: d.revenue,
            }))}
          />
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">チャネル別売上</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 text-left font-medium">チャネル</th>
                <th className="py-2 text-right font-medium">売上</th>
                <th className="py-2 text-right font-medium">シェア</th>
              </tr>
            </thead>
            <tbody>
              {view.channels.map((c) => (
                <tr key={c.channel} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 font-medium text-slate-900">{c.channel}</td>
                  <td className="py-2 text-right text-slate-900">{formatYen(c.revenue)}</td>
                  <td className="py-2 text-right text-slate-600">
                    {formatShare(c.share)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">商品別売上 TOP10</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 text-left font-medium w-7 sm:w-10">#</th>
                <th className="py-2 text-left font-medium">商品</th>
                <th className="py-2 text-left font-medium hidden sm:table-cell">カテゴリ</th>
                <th className="py-2 pl-3 whitespace-nowrap text-right font-medium">数量</th>
                <th className="py-2 pl-3 whitespace-nowrap text-right font-medium">売上</th>
              </tr>
            </thead>
            <tbody>
              {view.products.map((p, i) => (
                <tr key={p.key} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 text-slate-500">{i + 1}</td>
                  <td className="py-2">
                    <div className="font-medium text-slate-900"><Words>{p.productName}</Words></div>
                    {p.sku && <div className="text-xs text-slate-500">{p.sku}</div>}
                  </td>
                  <td className="py-2 hidden sm:table-cell text-slate-600">{p.category}</td>
                  <td className="py-2 pl-3 whitespace-nowrap text-right text-slate-700">
                    {p.quantity.toLocaleString()}
                  </td>
                  <td className="py-2 pl-3 whitespace-nowrap text-right font-medium text-slate-900">
                    {formatYen(p.revenue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
