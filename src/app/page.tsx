import CsvDropzone from "@/components/CsvDropzone";
import Words from "@/components/Words";
import {
  Sparkles,
  Layers,
  TrendingUp,
  MessageSquare,
  FileText,
  Shield,
} from "lucide-react";

export default function Home() {
  return (
    <div className="flex-1">
      {/* Hero */}
      <section className="border-b border-slate-200 bg-gradient-to-b from-white to-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-14 grid lg:grid-cols-2 gap-10 items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
              <Sparkles className="h-3.5 w-3.5" />
              業務ツールの見本（デモ）
            </span>
            <h1 className="mt-4 text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight">
              Excelで毎月やってる<span className="inline-block">売上集計を、</span>
              <br className="hidden sm:block" />
              <span className="text-blue-700"><span className="inline-block">CSVドラッグ→</span><span className="inline-block">1クリック</span></span>
              <span className="inline-block">で月次レポートに。</span>
            </h1>
            <p className="mt-4 text-slate-600 leading-relaxed">
              Amazon・楽天・Shopifyなど、販路ごとの売上を決まった列のCSVで取り込むだけで、ダッシュボード・前年同月比・商品TOP10・経営者向け月次サマリを自動生成。さらに、売上の数字をもとに
              <span className="font-semibold text-slate-800">AIが「来月どう動くべきか」まで答える</span>
              業務ツールです。
            </p>
            <div className="mt-6">
              <CsvDropzone />
            </div>
            <p className="mt-3 text-sm text-slate-600">
              CSVの形は、
              <a href="/csv-mihon.csv" download="売上CSVの見本.csv" className="font-medium text-blue-700 underline">
                見本のCSV（6行）
              </a>
              で確かめられます。<span className="inline-block">同じ列にそろえると読み込めます。</span>
            </p>
            <p className="mt-3 text-xs text-slate-500">
              ※ CSVの明細は、お使いのブラウザの中だけで扱います。AIの要約と相談を使う時だけ、集計した数字、販売チャネル名、上位10品の商品名と分類（同じ名前の商品がある時は商品コードも）、ファイル名、相談に書いた文をAIに送ります。
            </p>
          </div>

          {/* Before/After visualization */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Before</p>
              <p className="mt-1 text-sm font-semibold text-slate-700">
                Excelでの月末作業
              </p>
              <div className="mt-3 space-y-1.5 text-xs">
                <div className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                  <Words>amazon_sales.csv を開く</Words>
                </div>
                <div className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                  <Words>rakuten_export.csv をコピペ</Words>
                </div>
                <div className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                  <Words>shopify_orders.csv を結合</Words>
                </div>
                <div className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                  ピボットを毎月作り直し
                </div>
                <div className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                  グラフをスクショ → 共有
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 shadow-sm">
              <p className="text-xs font-medium text-blue-700">After</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                このツール
              </p>
              <div className="mt-3 space-y-1.5 text-xs">
                <div className="rounded bg-blue-100/60 px-2 py-1 text-slate-700">
                  列をそろえた<span className="inline-block">CSVをドロップ</span>
                </div>
                <div className="rounded bg-blue-100/60 px-2 py-1 text-slate-700">
                  ダッシュボード自動描画
                </div>
                <div className="rounded bg-blue-100/60 px-2 py-1 text-slate-700">
                  前月比・<span className="inline-block">前年同月比カード</span>
                </div>
                <div className="rounded bg-blue-100/60 px-2 py-1 text-slate-700">
                  AIが今月の傾向を要約
                </div>
                <div className="rounded bg-blue-100/60 px-2 py-1 text-slate-700">
                  チャットで打ち手を相談
                </div>
              </div>
            </div>
            <p className="col-span-2 text-xs text-slate-500">
              サンプルデータ（10,114行）は、選んでからダッシュボードの表が出るまで約0.5秒でした（2026年12月25日、手元のデスクトップPCで7回測定。PCや行数で変わります）。
            </p>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            このサンプルでできること
          </h2>
          <div className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <FeatureCard
              icon={<Layers className="h-5 w-5" />}
              title="複数チャネルCSVを統合"
              body="販路ごとのCSVを合算。この見本では「日付・チャネル・商品名・数量・単価」の列が要ります。各社の書き出しの形には、実案件で合わせます。"
            />
            <FeatureCard
              icon={<TrendingUp className="h-5 w-5" />}
              title="ダッシュボード自動描画"
              body="売上推移・チャネル別シェア・商品TOP10・前月比/前年同月比カード。"
            />
            <FeatureCard
              icon={<FileText className="h-5 w-5" />}
              title="経営者向け月次レポート"
              body="ページを開くだけで、月次サマリができます。テキストファイルに保存して渡せます。"
            />
            <FeatureCard
              icon={<Sparkles className="h-5 w-5" />}
              title="AI要約コメント"
              body="数字の動きをClaudeが3〜4文で要約。「何が起きてるか」を読み解くひと押し。"
            />
            <FeatureCard
              icon={<MessageSquare className="h-5 w-5" />}
              title="AI改善提案チャット"
              body="「来月どう動くべき？」「売上がいちばん落ちた月は？」を、売上の集計をもとにClaudeへ相談。"
            />
            <FeatureCard
              icon={<Shield className="h-5 w-5" />}
              title="明細はブラウザの中だけ"
              body="CSVの明細はブラウザに保存。AIを使う時だけ、集計した数字や上位10品の商品名、相談に書いた文を送ります。"
            />
          </div>
        </div>
      </section>

      {/* Context block */}
      <section className="bg-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-12 grid lg:grid-cols-3 gap-8">
          <div>
            <h3 className="text-sm font-semibold text-blue-700">想定ユーザー</h3>
            <p className="mt-2 text-slate-700 text-sm leading-relaxed">
              個人事業主〜小規模ECの店長・運営担当者。月末に複数チャネルのCSVを集計・サマリ作成している方。
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-blue-700">置き換える業務</h3>
            <p className="mt-2 text-slate-700 text-sm leading-relaxed">
              Excelの手作業ピボット・チャネル別集計のコピペ・経営層への月次報告書作成。
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-blue-700">カスタマイズ前提</h3>
            <p className="mt-2 text-slate-700 text-sm leading-relaxed">
              これは業務ツールの見本です。実案件では、お客様のCSV仕様・KPI・出力フォーマット（PDF/Slack/メール送付）に合わせて作り込みます。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-blue-700">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
          {icon}
        </span>
        <span className="text-sm font-semibold text-slate-900">{title}</span>
      </div>
      <p className="mt-3 text-sm text-slate-600 leading-relaxed">{body}</p>
    </div>
  );
}
