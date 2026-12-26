# 売上集計＋月次レポート自動化（業務ツールサンプル）

Excelで毎月やっている売上集計を、CSVをドラッグ→1クリックでダッシュボードと経営者向け月次レポートにするWebツールのデモです。AIの要約と相談も、ボタンで使えます。

「Excel・スプレッドシートの集計やコピペをAIで自動化します」というココナラ／ランサーズ出品の業務ツールサンプルとして公開しています。

## できること

- **CSV取込み**：複数チャネル（Amazon／楽天／Shopify 等）のCSVをまとめて取り込み。日付・チャネル・商品名・数量・単価の列が要る（各社の書き出しの形そのままは、この見本では読めない）
  - 一度に何個でも入れられる。あとから入れた時は「足して合算する」か「入れ替える」かを画面で選ぶ。中身が同じファイルは二重に足さない。期間が一部だけ重なるファイルは、足す前と集計の上で知らせる（額は減らさない）
  - 金額は桁区切り・¥・円・全角・マイナス（返品・値引き）・0円をそのまま読む。日付は `2026/7/1`・`2026-07-01`・`2026年7月1日`・時刻つきを読む。文字コードは UTF-8 と Shift_JIS
  - 読めない行は当て推量せずに飛ばし、「何行目・なぜ」を画面に出す。金額の「,」が囲まれていないなど、どちらとも読める行は、入れたうえで行番号を知らせる
  - 売上の列は「売上高」「合計」「売上(税込)」なども読む。「売上(千円)」「売上(USD)」のように（）が円の額と決まらない列は使わない（単価がそうなら、入れずに訳を出す）。見つからない時は数量×単価で計算し、その事と使わなかった列を画面に出す
- **ダッシュボード**：売上推移グラフ・チャネル別シェア・商品TOP10・前月比/前年同月比カードを自動描画
- **月次レポート**：経営者向けサマリ画面を自動生成。画面と同じ「集計の注意」も入れて、記号の飾りの無いテキストファイルで保存可
- **AI要約コメント**：数字の動きをClaudeが3〜4文で要約
- **AI改善提案チャット**：「来月どう動くべき？」「売上がいちばん落ちた月は？」を、売上の集計をもとにClaudeへ相談

## 技術スタック

- Next.js 16（App Router）＋ TypeScript ＋ Tailwind CSS v4
- Recharts（グラフ）／ PapaParse（CSV）／ Lucide React（アイコン）
- Anthropic Claude API（`@anthropic-ai/sdk`）
- Cloudflare Workers（ホスティング・OpenNext アダプタ）

APIキーはサーバーサイドのAPI Routeで扱い、ブラウザには渡しません。CSVの明細はブラウザの中（localStorage）だけで扱い、サーバーには送信しません。AIの要約と相談を使う時だけ、集計した数字・販売チャネル名・上位10品の商品名と分類・ファイル名・相談に書いた文を、サーバー経由でAnthropicのAPIへ送ります。

## 開発

```bash
npm install
npm run dev
```

http://localhost:3000 で起動します。鍵が無くても、集計と月次レポートは動きます（AIの相談は止まり、要約は数字から作った定型文になります）。

サンプルCSVを再生成したい場合：

```bash
npm run gen-sample
```

## 試験

```bash
npm test                # 取り込み・日付・複数ファイル・月の切替・API の型違い・回数制限（vitest）
npm run lint
npm run e2e             # 画面の通し。先に npm run build && npm start -- -p 3100 を立てておく
npm run test:hangup     # 途中で切ると AI の呼び出しも止まるか。立て方は scripts/hang-up-workerd.mjs の頭
npm run test:parallel   # 回数制限を並べて撃つ。立て方は scripts/rate-limit-parallel.mjs の頭。1日の回数を使い切るので、test:hangup とは別に立て直してから
```

## デプロイ（Cloudflare Workers / OpenNext アダプタ）

```bash
npm run cf:build     # OpenNext で .open-next/ を生成
npm run cf:preview   # ローカルの workerd で確認（http://127.0.0.1:8787）
npm run cf:deploy    # 本番へ
```

環境変数の置き場は2つに分かれます。

| 変数 | 置き場 | 備考 |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | `npx wrangler secret put ANTHROPIC_API_KEY` | 秘密。リポには絶対に置かない |
| `SUMMARIZE_MODEL` | `wrangler.jsonc` の `vars` | 既定 `claude-haiku-4-5` |
| `CHAT_MODEL` | `wrangler.jsonc` の `vars` | 既定 `claude-sonnet-4-6` |

ローカル開発でシークレットを使うときは `.dev.vars.example` を `.dev.vars` にコピーして値を入れます（`.dev.vars` は gitignore 済み）。

デプロイと検証をまとめて回すには `powershell -ExecutionPolicy Bypass -File .\deploy-cf.ps1`（`-DryRun` を付けるとデプロイせず検証だけ）。

### API の叩き方（`POST /api/summarize`）

リクエストボディの実例は `scripts/sample-summarize-body.json` にあります。

```bash
curl -s -X POST http://127.0.0.1:8787/api/summarize   -H "Content-Type: application/json"   --data-binary @scripts/sample-summarize-body.json
```

```json
{
  "month": "2026-07",
  "total": 12480000,
  "prevMonth": { "current": 12480000, "previous": 11250000, "delta": 1230000, "deltaRate": 0.1093 },
  "prevYear":  { "current": 12480000, "previous":  9860000, "delta": 2620000, "deltaRate": 0.2657 },
  "channels":  [{ "channel": "自社EC", "revenue": 5990000, "share": 0.48 }],
  "topProducts": [{ "productName": "オーガニックコットンTシャツ", "category": "アパレル", "revenue": 1840000, "quantity": 460 }]
}
```

レスポンスは2通りです。

- `{ "summary": "...", "source": "ai" }`＝AIの要約
- `{ "summary": "...", "source": "template", "reason": "off" | "failed" }`＝数字から作った定型文（`off`＝`ANTHROPIC_API_KEY` が未設定・`failed`＝AIの呼び出しに失敗。理由はサーバーのログ）

**定型文でも 200 が返ります**。つまり *200 が返った＝AI要約が生きている、ではない* ので、検証では `source` まで見てください。

## AI API の回数制限（公開デモ用・2026-09-20 追加）

`/api/chat` と `/api/summarize` は誰でも叩ける公開エンドポイントなので、Anthropic API の従量課金を守るために回数制限を入れています。

**制限値の定数は `src/lib/limits.ts` の `LIMITS` 1か所にまとまっています。変えるときはここだけ触ってください。**

| 制限 | 既定値 | 超過時 |
| --- | --- | --- |
| 同一IP（IPv6 は /64 単位）／1分 | 10 回 | `429` ＋ 日本語メッセージ |
| 同一IP／1日（JST 0:00 区切り） | 50 回 | `429` |
| デモ全体／1日（JST 0:00 区切り） | 300 回 | `429` |
| 1メッセージの入力文字数 | 2,000 字 | `400` |
| チャット履歴 | 20 件（10往復） / 合計 30,000 字 | `400`（画面は新しい方から収まる分だけ送る） |
| 文脈データの配列 | 月60・チャネル30・商品20 件 | `400`（画面は送る前に、新しい60か月・上位29チャネル＋「その他」に丸める） |
| 本文の大きさ | 200,000 バイト | `413` |
| 欄の型 | 文は文字列だけ・`role` は user／assistant だけ・数の欄は数に直せる物だけ | `400` |

数は **Durable Object 1つ**（`src/lib/rate-limiter-do.ts`・無料枠で使える SQLite の形）で数えます。読んでから書くまでに待ちを挟まないので、並べて撃たれても・isolate や拠点が分かれても、上限を越えて通りません。Durable Object が使えない時は通しません（利用料を守る側に倒す）。手元の Node（`npm run dev`・`npm start`）では、同じ関数でメモリに数えます。**最後の砦は Anthropic Console 側の月額上限**（設定済み）です。

⚠️ 初めて Durable Object を入れて出した後は、それより前の版へ `wrangler rollback` できません。前の形に戻す時は、コードを戻した新しい版を出します（`wrangler.jsonc` の `migrations` に `{ "tag": "v2", "deleted_classes": ["RateLimiter"] }` を足し、`durable_objects` を外す）。

`400`（入力長オーバー）は回数を消費せず、AI も呼ばれません（チェック順＝入力長 → 回数制限 → AI 呼び出し）。

### 回数制限の確認コマンド

```bash
# 11回連続 → 11回目が 429（1分10回の制限）
for i in $(seq 1 11); do
  curl -s -o /dev/null -w "$i: %{http_code}\n" -X POST "$BASE/api/summarize" \
    -H "Content-Type: application/json" --data-binary @scripts/sample-summarize-body.json
done

# 429 のヘッダ（どの制限に当たったかが x-ratelimit-scope に出る）
curl -s -D - -o /dev/null -X POST "$BASE/api/summarize" \
  -H "Content-Type: application/json" --data-binary @scripts/sample-summarize-body.json \
  | grep -iE "^HTTP|retry-after|x-ratelimit"

# 入力 2,001 字 → 400
node -e 'const b=require("./scripts/sample-summarize-body.json");b.topProducts[0].productName="あ".repeat(2001);console.log(JSON.stringify(b))' > /tmp/big.json
curl -s -w "\n%{http_code}\n" -X POST "$BASE/api/summarize" -H "Content-Type: application/json" --data-binary @/tmp/big.json
```

ローカルで日次制限まで試すときは `CF-Connecting-IP` ヘッダで IP を詐称できます（本番では Cloudflare が上書きするので効きません）。

### Vercel（旧）

前に置いていた `sales-report-app.vercel.app` は、`vercel.json` で今の URL へ転送するだけです。

## ライセンス

このサンプルのコードは MIT License で公開しています。
