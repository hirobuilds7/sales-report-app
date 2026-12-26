import type { NextConfig } from "next";

// OpenNext の initOpenNextCloudflareForDev() は呼ばん＝手元の Node で使う Cloudflare のバインディングが無い
// （回数制限の Durable Object は手元の偽の環境では動かず、`next build` のたびに警告が出る）。
const nextConfig: NextConfig = {};

export default nextConfig;
