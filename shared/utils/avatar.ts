export function getDefaultAvatarUrl(seed?: string): string {
  const cleanSeed = seed?.trim() || 'guest';
  return `/api/avatars/dicebear/${encodeURIComponent(cleanSeed)}.svg`;
}

export function resolveAvatarUrl(avatarUrl?: string | null, seed?: string): string {
  const trimmed = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
  if (trimmed) return trimmed;
  return getDefaultAvatarUrl(seed);
}

export function getAvatarPngUrl(seed?: string): string {
  const cleanSeed = seed?.trim() || 'guest';
  return `https://api.dicebear.com/9.x/avataaars/png?seed=${encodeURIComponent(cleanSeed)}`;
}

export function getDefaultAvatarUrlWithBase(seed: string | undefined, apiBase: string): string {
  const cleanSeed = seed?.trim() || 'guest';
  return `${apiBase}/api/avatars/dicebear/${encodeURIComponent(cleanSeed)}.svg`;
}
