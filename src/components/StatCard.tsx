import { formatYen, formatPercent, type ComparisonStat } from "@/lib/aggregate";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";

export function MetricCard({
  label,
  value,
  hint,
  emphasis = false,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={[
        "rounded-xl border p-5 max-sm:p-4 shadow-sm",
        emphasis
          ? "border-blue-200 bg-gradient-to-br from-blue-50 to-white"
          : "border-slate-200 bg-white",
      ].join(" ")}
    >
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl max-sm:text-xl font-bold tracking-tight text-slate-900 [overflow-wrap:anywhere]">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function CompareCard({
  label,
  stat,
}: {
  label: string;
  stat: ComparisonStat;
}) {
  const positive = stat.deltaRate !== null && stat.deltaRate > 0;
  const negative = stat.deltaRate !== null && stat.deltaRate < 0;
  const noData = stat.deltaRate === null;
  // 大きい字は増減率（今月の売上を大きく出すと、売上合計・前月比・前年同月比の3枚が同じ額に見える＝2026-11-12）。
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 max-sm:p-4 shadow-sm">
      <p className="text-xs font-medium text-slate-500 break-keep">{label}</p>
      <p
        className={[
          "mt-1 flex items-center gap-1 text-2xl max-sm:text-xl font-bold tracking-tight",
          positive ? "text-emerald-700" : negative ? "text-red-700" : "text-slate-500",
        ].join(" ")}
      >
        {positive ? (
          <ArrowUp className="h-5 w-5" aria-hidden />
        ) : negative ? (
          <ArrowDown className="h-5 w-5" aria-hidden />
        ) : noData ? null : (
          <Minus className="h-5 w-5" aria-hidden />
        )}
        {formatPercent(stat.deltaRate)}
      </p>
      {noData ? (
        <p className="mt-2 text-xs text-slate-500">
          {stat.hasPrevious ? `比べる月の売上が${formatYen(stat.previous)}のため、率は出せません` : "比較対象月のデータなし"}
        </p>
      ) : (
        <p className="mt-2 flex flex-wrap text-xs text-slate-500">
          <span className="whitespace-nowrap">{formatYen(stat.current)}</span>
          <span className="whitespace-nowrap">（前: {formatYen(stat.previous)}）</span>
        </p>
      )}
    </div>
  );
}
