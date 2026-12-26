"use client";

import {
  AreaChart,
  Area,
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { formatAxisYen, formatYen } from "@/lib/aggregate";

type Datum = { label: string; revenue: number };

export default function RevenueTrendChart({ data, unit }: { data: Datum[]; unit: "か月" | "日" }) {
  const largest = data.reduce((m, d) => Math.max(m, Math.abs(d.revenue)), 0);
  // 1つだけでは線にならない＝点が1つ浮いた絵の代わりに、額を字で出す
  if (data.length === 1) {
    return (
      <div className="flex min-h-40 flex-col lg:min-h-72 items-center justify-center gap-1 text-center">
        <p className="text-sm text-slate-600">{data[0].label}</p>
        <p className="text-2xl font-bold text-slate-900">{formatYen(data[0].revenue)}</p>
        <p className="text-xs text-slate-500">2{unit}分以上のデータがあると、推移のグラフが出ます。</p>
      </div>
    );
  }
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
            </linearGradient>
          </defs>
          {/* 縦線は月の字とずれた所に立つので出さない。字の真上に印（tickLine）を出す */}
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis
            dataKey="label"
            stroke="#64748b"
            tick={{ fontSize: 12 }}
            tickLine={{ stroke: "#94a3b8" }}
            axisLine={{ stroke: "#cbd5e1" }}
          />
          <YAxis
            stroke="#64748b"
            tick={{ fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: "#cbd5e1" }}
            tickFormatter={(v: number) => formatAxisYen(v, largest)}
          />
          <Tooltip
            contentStyle={{
              borderRadius: 8,
              border: "1px solid #e2e8f0",
              fontSize: 12,
            }}
            formatter={(v) => formatYen(typeof v === "number" ? v : Number(v) || 0)}
            labelStyle={{ color: "#334155" }}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            name="売上"
            stroke="#2563eb"
            strokeWidth={2}
            fill="url(#revFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
