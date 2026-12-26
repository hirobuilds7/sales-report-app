# 売上レポートアプリ（Next 16 / App Router / API Route 2本）を Cloudflare Workers へ
# ビルド + デプロイ + 検証する
# 使い方:
#   検証だけ（デプロイしない）: powershell -ExecutionPolicy Bypass -File .\deploy-cf.ps1 -DryRun
#   本番へ出す             : powershell -ExecutionPolicy Bypass -File .\deploy-cf.ps1
#
# 前提＝ANTHROPIC_API_KEY は wrangler secret に入っていること（1回だけ手で入れる）:
#      npx wrangler secret put ANTHROPIC_API_KEY
#    secret が未設定でもアプリは落ちない（route.ts が定型文を返す設計）＝
#      だから「200 が返った」だけでは AI 要約が生きている証拠にならない。
#      下の検証は本文の印（"source":"ai"＝本物／"template"＝定型文）まで見る。
param(
  [switch]$DryRun
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# 1) ビルド（.open-next/ は opennextjs-cloudflare が毎回作り直す）
npm run cf:build
if ($LASTEXITCODE -ne 0) { Write-Error "cf:build failed (exit $LASTEXITCODE)" }

# 1-b) 成果物の実在チェック＝「ビルドが通った」ではなく「出荷物がある」を見る
if (-not (Test-Path "$root\.open-next\worker.js")) { Write-Error ".open-next\worker.js が無い" }
if (-not (Test-Path "$root\.open-next\assets"))    { Write-Error ".open-next\assets が無い" }
$assets = Get-ChildItem -Recurse -File "$root\.open-next\assets"
$assetMB = [math]::Round((($assets | Measure-Object Length -Sum).Sum / 1MB), 2)
Write-Output ("assets = {0} files / {1} MB  |  worker.js = {2} bytes" -f `
  $assets.Count, $assetMB, (Get-Item "$root\.open-next\worker.js").Length)

# 1-c) 秘密の漏れ検査＝出荷物に APIキーの実体が混ざっていないか（sk-ant- で始まる文字列）
$leak = Select-String -Path "$root\.open-next\worker.js" -Pattern 'sk-ant-' -SimpleMatch -Quiet
if ($leak) { Write-Error "worker.js に APIキーらしき文字列が混ざっている＝出荷中止" }
Write-Output "OK  出荷物に sk-ant- 文字列なし"

# 2) dry-run＝本番に触らずに「wrangler が受け付ける形か」を確認する
if (Test-Path "$root\.wrangler-dry") { Remove-Item -Recurse -Force "$root\.wrangler-dry" }
npx --yes wrangler deploy --dry-run --outdir=.wrangler-dry
if ($LASTEXITCODE -ne 0) { Write-Error "wrangler dry-run failed (exit $LASTEXITCODE)" }
if ($DryRun) { Write-Output "DRY-RUN OK（-DryRun 指定＝ここで終了。本番デプロイはしていない）"; exit 0 }

# 3) デプロイ（ここから先は本番）
npm run cf:deploy
if ($LASTEXITCODE -ne 0) { Write-Error "cf:deploy failed (exit $LASTEXITCODE)" }

# 4) 検証＝出荷される値そのもの
$base = "https://sales-report-app.hirobuilds7.workers.dev"

Write-Output "伝播待ち..."
$ready = $false
for ($i = 1; $i -le 30; $i++) {
  $code = curl.exe -s -o NUL -w "%{http_code}" --max-time 10 "$base/"
  if ($code -eq "200") { Write-Output ("  {0}回目で 200" -f $i); $ready = $true; break }
  Start-Sleep -Seconds 3
}
if (-not $ready) { Write-Error "90秒待っても 200 が返らない＝デプロイを疑う" }

$paths = @("/", "/dashboard", "/report")
$fail = 0
foreach ($p in $paths) {
  $code = curl.exe -s -o NUL -w "%{http_code}" --max-time 30 "$base$p"
  if ($code -eq "200") { Write-Output ("OK  {0} -> {1}" -f $p, $code) }
  else { Write-Output ("NG  {0} -> {1}" -f $p, $code); $fail++ }
}

# 4-b) API 実測＝POST /api/summarize（本体は README「API の叩き方」のサンプルと同じ形）
$sample = Join-Path $root "scripts\sample-summarize-body.json"
if (-not (Test-Path $sample)) { Write-Error "$sample が無い" }
$tmp = [System.IO.Path]::GetTempFileName()
$apiCode = curl.exe -s -o $tmp -w "%{http_code}" --max-time 90 `
  -X POST "$base/api/summarize" -H "Content-Type: application/json" --data-binary "@$sample"
$apiBody = Get-Content -Raw -Encoding UTF8 $tmp
Remove-Item $tmp -Force
if ($apiCode -eq "200") { Write-Output "OK  POST /api/summarize -> 200" } else { Write-Output ("NG  POST /api/summarize -> {0}" -f $apiCode); $fail++ }
# ここが肝＝secret 未設定でも・AI の呼び出しに失敗しても 200 は返る（定型文）。本物の AI 要約が出ているかを本文の印で見る。
if ($apiBody -match '"source":"ai"') {  # ASCIIだけで照合（cp932 で読まれると日本語が外れて、誤って OK になるため）
  Write-Output "OK  source=ai＝AI要約が生きている"
} elseif ($apiBody -match '"reason":"off"') {
  Write-Output "NG  定型文が返っている（off）＝wrangler secret put ANTHROPIC_API_KEY が未実施"
  $fail++
} else { Write-Output "NG  定型文が返っている＝AI の呼び出しに失敗（理由は wrangler tail か Cloudflare のログの「AI要約の失敗」）"; $fail++ }
Write-Output ("    body(先頭200字): {0}" -f $apiBody.Substring(0, [Math]::Min(200, $apiBody.Length)))

# 5) このアプリは noindex を付けない公開ページ＝X-Robots-Tag が出ていないことを確認する
Write-Output "--- headers（X-Robots-Tag が出ていないのが正しい） ---"
$hdr = curl.exe -sI --max-time 30 "$base/"
$hdr
if ($hdr -match "(?i)x-robots-tag") { Write-Output "NG  X-Robots-Tag が付いている（公開ページなので付けない）"; $fail++ }
else { Write-Output "OK  X-Robots-Tag なし" }

if ($fail -gt 0) { Write-Error ("VERIFY FAILED: {0} check(s) failed" -f $fail) }
Write-Output "VERIFY OK: ページ3本 200 + API 200(本物の要約) + noindex なし"
