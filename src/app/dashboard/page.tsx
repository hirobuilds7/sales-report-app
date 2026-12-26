"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { setDataset, useDataset } from "@/lib/store";
import { Ask, PLAIN } from "@/components/CsvDropzone";
import DataNotice from "@/components/DataNotice";
import EmptyDataset from "@/components/EmptyDataset";
import { MetricCard, CompareCard } from "@/components/StatCard";
import RevenueTrendChart from "@/components/charts/RevenueTrendChart";
import Words from "@/components/Words";
import ChannelPieChart from "@/components/charts/ChannelPieChart";
import {
  aggregateByChannel,
  aggregateByProduct,
  compareTotals,
  formatMonth,
  formatYen,
  listMonths,
  monthlyTrend,
} from "@/lib/aggregate";
import { fileNames, ownFiles } from "@/lib/dataset";
import { FileText, Trash2, Upload } from "lucide-react";

export default function DashboardPage() {
  const { dataset, loaded } = useDataset();
  const [askingDiscard, setAskingDiscard] = useState(false);

  const view = useMemo(() => {
    if (!dataset) return null;
    const months = listMonths(dataset.rows);
    const latest = months[months.length - 1];
    const monthly = monthlyTrend(dataset.rows);
    const channel = aggregateByChannel(dataset.rows);
    const products = aggregateByProduct(dataset.rows, 10);
    const productCount = aggregateByProduct(dataset.rows, Infinity).length;
    const totals = compareTotals(dataset.rows, latest);
    const totalRevenue = dataset.rows.reduce((s, r) => s + r.revenue, 0);
    return { months, latest, monthly, channel, products, productCount, totals, totalRevenue };
  }, [dataset]);

  if (!loaded) return null;
  if (!dataset || !view) return <EmptyDataset purpose="ダッシュボード" />;

  const own = ownFiles(dataset);
  const discard = () => {
    setAskingDiscard(false);
    setDataset(null);
  };

  // 幅は決めておく＝データの中身（字の長さ）で頁の幅が変わらないように
  return (
    <div className="mx-auto w-full max-w-[822px] px-6 pt-8 pb-24 space-y-8 lg:max-w-[876px]">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-blue-700">ダッシュボード</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            売上サマリ・全期間
          </h1>
          <p className="mt-1 text-sm text-slate-500 wrap-anywhere">
            データソース: <span className="inline-block max-w-full font-medium text-slate-700">{dataset.sourceName}</span>{" "}
            <span className="inline-block">（{formatMonth(view.months[0])} 〜 {formatMonth(view.latest)}、{dataset.rows.length.toLocaleString()}件）</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 whitespace-nowrap">
          <Link
            href="/report"
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <FileText className="h-4 w-4" />
            月次レポートを見る
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" />
            CSVを足す・入れ替える
          </Link>
          <button
            type="button"
            onClick={() => (own.length > 0 ? setAskingDiscard(true) : discard())}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            <Trash2 className="h-4 w-4" />
            データを破棄
          </button>
        </div>
      </div>

      {askingDiscard && (
        <Ask label="データを破棄する前の確認">
          <p className="break-words font-semibold text-slate-900">
            {fileNames(own.map((f) => f.name))} を、この画面から消しますか？
          </p>
          <p>もう一度見る時は、CSVを入れ直してください。手元のファイルは消えません。</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={discard} className={PLAIN}>
              消す
            </button>
            <button type="button" onClick={() => setAskingDiscard(false)} className={PLAIN}>
              やめる
            </button>
          </div>
        </Ask>
      )}

      <DataNotice />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="期間内 総売上"
          value={formatYen(view.totalRevenue)}
          hint={`${view.monthly.length}か月の合計`}
          emphasis
        />
        <CompareCard
          label={`${formatMonth(view.latest)} 前月比`}
          stat={view.totals.vsPrevMonth}
        />
        <CompareCard
          label={`${formatMonth(view.latest)} 前年同月比`}
          stat={view.totals.vsPrevYear}
        />
        <MetricCard
          label="取扱SKU数"
          value={view.productCount.toLocaleString()}
          hint={`カテゴリ ${new Set(dataset.rows.map((r) => r.category)).size}種類`}
        />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="min-w-0 lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">月別売上推移</h2>
            <span className="text-xs text-slate-500">月次・全チャネル合算</span>
          </div>
          <div className="mt-2">
            <RevenueTrendChart
              unit="か月"
              data={view.monthly.map((m) => ({
                label: formatMonth(m.month),
                revenue: m.revenue,
              }))}
            />
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">チャネル別売上</h2>
          <p className="text-xs text-slate-500">期間合計に占めるシェア</p>
          <div className="mt-2">
            <ChannelPieChart
              data={view.channel.map((c) => ({ channel: c.channel, revenue: c.revenue }))}
            />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">商品別売上 TOP10</h2>
          <span className="text-xs text-slate-500">期間合計</span>
        </div>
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
                  <td className="py-2 pl-3 whitespace-nowrap text-right text-slate-700">{p.quantity.toLocaleString()}</td>
                  <td className="py-2 pl-3 whitespace-nowrap text-right font-medium text-slate-900">{formatYen(p.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
