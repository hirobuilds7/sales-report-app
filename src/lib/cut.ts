/** 先頭から n 字まで。絵文字の途中で切れる時は、その字ごと落とす（片割れの字を画面や AI に渡さない） */
export const cut = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
