export type Rejection = Readonly<{ ok: false; code: string; reason: string }>;
export type Check = Readonly<{ ok: true }> | Rejection;
export function reject(code: string, reason: string): Rejection {
  return Object.freeze({ ok: false, code, reason });
}
