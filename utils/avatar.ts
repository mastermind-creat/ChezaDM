export function getDefaultAvatarUrl(seed?: string): string {
  const cleanSeed = seed?.trim() || 'guest';
  return `/api/avatars/dicebear/${encodeURIComponent(cleanSeed)}.svg`;
}

export function resolveAvatarUrl(avatarUrl?: string | null, seed?: string): string {
  const trimmed = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
  if (trimmed) return trimmed;
  return getDefaultAvatarUrl(seed);
}
