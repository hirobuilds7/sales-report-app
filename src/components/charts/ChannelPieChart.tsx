"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { formatShare, formatYen } from "@/lib/aggregate";
import { pieSlices } from "@/lib/pie-slices";

const COLORS = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#0284c7", "#dc2626"];
const OTHERS_COLOR = "#64748b";

type Datum = { channel: string; revenue: number };

export default function ChannelPieChart({ data: channels }: { data: Datum[] }) {
  const { slices: data, rest, notDrawn } = pieSlices(channels);
  const legend = data.map((c, i) => ({ ...c, color: rest.length > 0 && i === data.length - 1 ? OTHERS_COLOR : COLORS[i] }));
  // 凡例は名前の順（「その他」は最後）
  const named = legend.slice(0, rest.length > 0 ? -1 : undefined).sort((a, b) => (a.channel < b.channel ? -1 : 1));
  const total = data.reduce((s, c) => s + c.revenue, 0);
  const amounts = (list: Datum[]) => list.map((c) => `${c.channel} ${formatYen(c.revenue)}`).join("、");
  return (
    <>
      <div className="h-[270px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="revenue"
              nameKey="channel"
              cx="50%"
              cy="50%"
              innerRadius={55}
              outerRadius={95}
              paddingAngle={data.length > 1 ? 2 : 0}
            >
              {legend.map((c, i) => (
                <Cell key={i} fill={c.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12 }}
              formatter={(v, _name, item) => [
                formatYen(typeof v === "number" ? v : Number(v) || 0),
                (item?.payload as { channel?: string } | undefined)?.channel ?? "",
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      {/* 凡例は円の外に置く＝チャネルの数や名前の長さで、円に重ならない */}
      <ul className="-mt-[5px] mb-[5px] px-[5px] text-center text-[12px] text-slate-600">
        {[...named, ...legend.slice(named.length)].map((c) => (
          <li key={c.channel} className="mr-2.5 inline-block max-w-full break-words">
            <svg width="14" height="14" viewBox="0 0 32 32" className="mr-1 inline-block align-middle" aria-hidden>
              <circle cx="16" cy="16" r="16" fill={c.color} />
            </svg>
            <span>{c.channel}</span>{" "}
            <span className="font-medium whitespace-nowrap text-slate-900">{formatShare(c.revenue / total)}</span>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer underline">「その他」の{rest.length}チャネルを見る</summary>
          <p className="mt-1 break-words">{amounts(rest)}</p>
        </details>
      )}
      {notDrawn.length > 0 && (
        <p className="break-words text-xs text-slate-500">
          グラフに出せない0円以下のチャネル: {amounts(notDrawn)}
        </p>
      )}
    </>
  );
}
