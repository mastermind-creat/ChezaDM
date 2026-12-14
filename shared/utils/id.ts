export function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export function generateShortID(length: number = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  try {
    const arr = new Uint32Array(length);
    (typeof crypto !== 'undefined' && typeof (crypto as any).getRandomValues === 'function'
      ? crypto
      : {
          getRandomValues: (a: Uint32Array) => {
            for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 0xFFFFFFFF) >>> 0;
            return a;
          },
        }
    ).getRandomValues(arr);
    return Array.from(arr, (v) => chars[v % chars.length]).join('');
  } catch {
    return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  }
}
