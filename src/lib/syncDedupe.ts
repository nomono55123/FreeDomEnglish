// 同步內容比對用的 key。取捨：用去掉 updatedAt 的 JSON.stringify，不算雜湊
// （無依賴、無碰撞；key 只存記憶體 ref，長度不是問題）。頂層欄位先排序，
// 呼叫端組 payload 的欄位順序不同也會得到同一個 key；巢狀內容照原順序。
export function syncPayloadKey(payload: Record<string, unknown>): string {
  const { updatedAt: _updatedAt, ...rest } = payload;
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(rest).sort()) sorted[k] = rest[k];
  return JSON.stringify(sorted);
}

// 推送過的 key 要綁帳號：同一分頁換帳號時，相同內容不能被當成「沒變」。
export function pushedKeyFor(username: string, payloadKey: string): string {
  return JSON.stringify([username, payloadKey]);
}

// Worker 在 KV 寫入失敗時回 200 加 localOnly，不算送出成功。
export function isPushAccepted(ok: boolean, body: unknown): boolean {
  if (!ok) return false;
  if (typeof body !== 'object' || body === null) return false;
  return (body as { localOnly?: unknown }).localOnly !== true;
}
