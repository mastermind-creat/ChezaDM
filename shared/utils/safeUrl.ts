export function sanitizeExternalUrl(
  raw: string | null | undefined,
  options?: { allowRelativeUploads?: boolean; allowMailto?: boolean }
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096) return null;

  if (
    options?.allowRelativeUploads &&
    /^\/api\/(?:uploads\/files|avatars|chat-theme-images|chat-theme-videos)\/[a-zA-Z0-9._-]+(?:\?[a-zA-Z0-9_=&%.-]+)?$/.test(
      trimmed
    )
  ) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'https:' || protocol === 'http:') {
      return parsed.toString();
    }
    if (options?.allowMailto && protocol === 'mailto:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isPaystackCheckoutUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'checkout.paystack.com' || host.endsWith('.paystack.com');
  } catch {
    return false;
  }
}

export function resolveApiMediaUrl(
  rawUrl: string | null | undefined,
  apiBase: string
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('file://')) {
    return trimmed;
  }
  const cleanBase = (apiBase || '').replace(/\/+$/, '');
  if (trimmed.startsWith('/')) {
    return cleanBase ? `${cleanBase}${trimmed}` : trimmed;
  }
  return trimmed;
}
