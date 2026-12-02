// 同步內容比對用的 key。取捨：用去掉 updatedAt 的 JSON.stringify，不算雜湊
// （無依賴、無碰撞；key 只存記憶體 ref，長度不是問題）。頂層欄位先排序，
// 呼叫端組 payload 的欄位順序不同也會得到同一個 key；巢狀內容照原順序。
export function syncPayloadKey(payload: Record<string, unknown>): string {
  const { updatedAt: _updatedAt, ...rest } = payload;
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(rest).sort()) sorted[k] = rest[k];
  return JSON.stringify(sorted);
}
