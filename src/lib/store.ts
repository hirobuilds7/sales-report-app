"use client";

import { useSyncExternalStore } from "react";
import { readStored, STORAGE_KEY, writeStored } from "./dataset";
import type { SalesDataset } from "./types";

type State = {
  dataset: SalesDataset | null;
  /** ブラウザの保存を読み終えたか（サーバーで描く時は false） */
  loaded: boolean;
  /** この端末に保存できたか */
  saved: boolean;
};

const BEFORE_LOAD: State = { dataset: null, loaded: false, saved: true };
let state = BEFORE_LOAD;
const listeners = new Set<() => void>();
const storage = () => localStorage;

/** 別のタブで替えた・消したデータに合わせる。この端末に保存できなかったデータは、ここにしか無いので消さない */
function onOtherTab(e: StorageEvent) {
  if ((e.key !== null && e.key !== STORAGE_KEY) || !state.saved) return;
  state = { dataset: readStored(storage), loaded: true, saved: true };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onOtherTab);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onOtherTab);
  };
}

function getSnapshot(): State {
  if (!state.loaded) state = { dataset: readStored(storage), loaded: true, saved: true };
  return state;
}

export function setDataset(dataset: SalesDataset | null) {
  state = { dataset, loaded: true, saved: writeStored(storage, dataset) };
  listeners.forEach((l) => l());
}

/** いま入っているデータ（画面の外から見る時） */
export const currentDataset = () => getSnapshot().dataset;

export function useDataset() {
  return useSyncExternalStore(subscribe, getSnapshot, () => BEFORE_LOAD);
}
