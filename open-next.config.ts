// OpenNext（Cloudflare Workers アダプタ）の最小構成
// 公式（https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/）の最小形そのまま。
// ISR/増分キャッシュ（R2 等）は使わない＝このアプリは静的ページ＋API Route 2本だけで ISR ルートが無い。
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig();
