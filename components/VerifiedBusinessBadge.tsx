import React, { useEffect, useState } from 'react';
import { BadgeCheck } from 'lucide-react';

interface BusinessBadgeInfo {
  businessName: string;
  category?: string;
  county?: string;
  expiresAt?: number;
}

const badgeCache = new Map<string, { badge: BusinessBadgeInfo | null; ts: number }>();
const CACHE_TTL_MS = 60_000;

export const VerifiedBusinessBadge: React.FC<{
  userId?: string;
  compact?: boolean;
  className?: string;
}> = ({ userId, compact = false, className = '' }) => {
  const [badge, setBadge] = useState<BusinessBadgeInfo | null>(null);

  useEffect(() => {
    if (!userId) {
      setBadge(null);
      return;
    }
    const cached = badgeCache.get(userId);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      setBadge(cached.badge);
      return;
    }
    let cancelled = false;
    fetch(`/api/users/${encodeURIComponent(userId)}/business-badge`, {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const found = d?.badge || null;
        badgeCache.set(userId, { badge: found, ts: Date.now() });
        if (!cancelled) setBadge(found);
      })
      .catch(() => {
        if (!cancelled) setBadge(null);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!badge) return null;

  return (
    <span
      title={`Verified Business: ${badge.businessName}${badge.county ? ` (${badge.county})` : ''}`}
      aria-label={`Verified Business: ${badge.businessName}`}
      className={`inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400 shrink-0 ${className}`}
    >
      <BadgeCheck className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {!compact && <span>Verified Business</span>}
    </span>
  );
};
