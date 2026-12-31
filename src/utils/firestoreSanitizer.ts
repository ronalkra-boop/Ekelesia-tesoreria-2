/**
 * Recursively removes all properties with `undefined` values from an object
 * before sending it to Firebase Firestore (which throws an error on `undefined`).
 * Preserves valid falsy values such as `0`, `""`, `false`, and `null`.
 */
export function sanitizeFirestoreData<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }

  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => sanitizeFirestoreData(item)) as unknown as T;
  }

  if (typeof input === 'object') {
    const proto = Object.getPrototypeOf(input);
    if (proto === Object.prototype || proto === null) {
      const cleaned: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
        if (val === undefined) continue;
        if (typeof val === 'number' && Number.isNaN(val)) continue;
        cleaned[key] = sanitizeFirestoreData(val);
      }
      return cleaned as T;
    }
  }

  return input;
}
