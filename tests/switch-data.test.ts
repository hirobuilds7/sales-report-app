// データを替えると、前のデータで作った物（会話・要約・選んだ月）が残らない事。
// React は key が替わると中身を作り直す。画面を通した確かめは scripts/e2e.mjs の「長い会話」
import { expect, it, vi } from "vitest";
import ReportPage from "@/app/report/page";
import AiChatWidget from "@/components/AiChatWidget";
import { makeDataset } from "@/lib/dataset";
import type { SalesDataset } from "@/lib/types";

let dataset: SalesDataset | null = null;
vi.mock("@/lib/store", () => ({ useDataset: () => ({ dataset, loaded: true, saved: true }) }));

it.each([["AI の相談", AiChatWidget], ["月次レポート", ReportPage]])("データを替えると、%sは作り直す", (_, Screen) => {
  const keyOf = (at: string) => {
    dataset = makeDataset([{ name: "a.csv", rows: [], skipped: [] }], [], at);
    return (Screen() as React.ReactElement).key;
  };
  const first = keyOf("2026-07-01T00:00:00.000Z");
  expect(first).toBeTruthy();
  expect(keyOf("2026-07-01T00:00:00.000Z")).toBe(first); // 同じデータなら残す
  expect(keyOf("2026-07-01T00:00:00.001Z")).not.toBe(first);
});
