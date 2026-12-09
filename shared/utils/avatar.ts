/**
 * Returns a DiceBear PNG avatar URL for a given seed string.
 * Uses the "initials" style which renders well and doesn't require SVG support.
 */
export function getAvatarPngUrl(seed: string): string {
  const encoded = encodeURIComponent(seed);
  return `https://api.dicebear.com/7.x/initials/png?seed=${encoded}&size=128&backgroundColor=007BFF,10B981,F97316,E11D48,8B5CF6`;
}
