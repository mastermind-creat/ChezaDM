import React from 'react';
import type { BubbleDecorationKind } from '../shared/constants/bubbleStyles';

interface BubbleFrameDecorationProps {
  kind: BubbleDecorationKind;
  compact?: boolean;
}

/**
 * Lightweight inline SVG mascots, seasonal accents, and armor crest frames
 * overlaid along the edges of illustrated chat bubbles. Always pointer-events-none.
 */
export const BubbleFrameDecoration: React.FC<BubbleFrameDecorationProps> = ({
  kind,
  compact = false,
}) => {
  if (!kind || kind === 'none') return null;
  const s = compact ? 0.8 : 1;

  switch (kind) {
    case 'ginger_cookie':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 40 44"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 32 * s, height: 35 * s, left: -12 * s, top: '50%', transform: 'translateY(-54%)' }}
          >
            <circle cx="20" cy="24" r="14" fill="#D98A42" stroke="#783A12" strokeWidth="2" />
            <path d="M9 17C11 6 29 6 31 17" fill="#E03A2E" stroke="#783A12" strokeWidth="1.5" />
            <circle cx="29" cy="11" r="4" fill="#FFFFFF" stroke="#783A12" strokeWidth="1.2" />
            <rect x="8" y="15" width="24" height="5" rx="2.5" fill="#FFFFFF" stroke="#783A12" strokeWidth="1.2" />
            <circle cx="15" cy="24" r="2" fill="#3A1D0B" />
            <circle cx="25" cy="24" r="2" fill="#3A1D0B" />
            <path d="M15 29Q20 33 25 29" stroke="#FFFFFF" strokeWidth="2" fill="none" strokeLinecap="round" />
            <circle cx="12" cy="27.5" r="2" fill="#F87171" opacity="0.65" />
            <circle cx="28" cy="27.5" r="2" fill="#F87171" opacity="0.65" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 18 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 12 * s, height: 22 * s, right: -6 * s, top: '50%', transform: 'translateY(-50%)' }}
          >
            <ellipse cx="7" cy="7" rx="7" ry="4" fill="#E89B49" stroke="#783A12" strokeWidth="1.5" />
            <ellipse cx="7" cy="21" rx="7" ry="4" fill="#E89B49" stroke="#783A12" strokeWidth="1.5" />
          </svg>
        </>
      );

    case 'bubbly_otter':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 38 40"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 30 * s, height: 32 * s, left: -11 * s, bottom: -4 * s }}
          >
            <ellipse cx="18" cy="28" rx="12" ry="10" fill="#B68456" stroke="#5A391E" strokeWidth="1.6" />
            <circle cx="18" cy="15" r="10.5" fill="#C79667" stroke="#5A391E" strokeWidth="1.6" />
            <circle cx="10" cy="8" r="3.2" fill="#A67247" stroke="#5A391E" strokeWidth="1.4" />
            <circle cx="26" cy="8" r="3.2" fill="#A67247" stroke="#5A391E" strokeWidth="1.4" />
            <ellipse cx="18" cy="18" rx="6" ry="4.5" fill="#F2DEC6" />
            <circle cx="14.5" cy="13.5" r="1.6" fill="#2E1B0C" />
            <circle cx="21.5" cy="13.5" r="1.6" fill="#2E1B0C" />
            <ellipse cx="18" cy="16.5" rx="2.4" ry="1.6" fill="#3B2314" />
            <circle cx="28" cy="26" r="4" fill="#E0F7FF" stroke="#38BDF8" strokeWidth="1.2" opacity="0.92" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 16 * s, height: 16 * s, right: -4 * s, top: -6 * s }}
          >
            <circle cx="11" cy="12" r="7" fill="#E0F7FF" stroke="#38BDF8" strokeWidth="1.4" opacity="0.92" />
            <circle cx="8.5" cy="9.5" r="2" fill="#FFFFFF" />
            <circle cx="19" cy="6" r="3" fill="#E0F7FF" stroke="#38BDF8" strokeWidth="1" opacity="0.9" />
          </svg>
        </>
      );

    case 'snappy_crab':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 22 * s, height: 22 * s, left: -7 * s, top: -9 * s }}
          >
            <path d="M18 22C10 21 5 15 6 8C8 11 11 11 13 9C15 12 18 11 18 6C23 10 24 17 18 22Z" fill="#F25B44" stroke="#99281B" strokeWidth="1.6" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 22 * s, height: 22 * s, right: -7 * s, top: -9 * s }}
          >
            <path d="M10 22C18 21 23 15 22 8C20 11 17 11 15 9C13 12 10 11 10 6C5 10 4 17 10 22Z" fill="#F25B44" stroke="#99281B" strokeWidth="1.6" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 46 14"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 34 * s, height: 11 * s, left: '50%', top: -6 * s, transform: 'translateX(-50%)' }}
          >
            <circle cx="13" cy="7" r="5" fill="#FFFFFF" stroke="#99281B" strokeWidth="1.4" />
            <circle cx="13.5" cy="7" r="2.2" fill="#2B110D" />
            <circle cx="33" cy="7" r="5" fill="#FFFFFF" stroke="#99281B" strokeWidth="1.4" />
            <circle cx="32.5" cy="7" r="2.2" fill="#2B110D" />
          </svg>
        </>
      );

    case 'notebook_sketch':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 26 20"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 20 * s, height: 16 * s, left: -7 * s, top: -7 * s }}
          >
            <path d="M22 14C14 17 4 15 5 8C6 3 13 3 13 8C13 11 9 12 7 10" fill="none" stroke="#2CA3DC" strokeWidth="2.3" strokeLinecap="round" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 26 20"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 20 * s, height: 16 * s, right: -6 * s, bottom: -6 * s }}
          >
            <path d="M4 6C12 3 22 5 21 12C20 17 13 17 13 12C13 9 17 8 19 10" fill="none" stroke="#2CA3DC" strokeWidth="2.3" strokeLinecap="round" />
          </svg>
        </>
      );

    case 'pastel_blossom':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 21 * s, height: 21 * s, left: -7 * s, top: -7 * s }}
          >
            <g transform="translate(14,14)">
              {[0, 72, 144, 216, 288].map((a) => (
                <ellipse key={a} cx="0" cy="-6" rx="3.4" ry="5.5" fill="#F472A8" stroke="#BE3B72" strokeWidth="1" transform={`rotate(${a})`} />
              ))}
              <circle r="2.8" fill="#FEF08A" stroke="#CA8A04" strokeWidth="0.9" />
            </g>
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 17 * s, height: 17 * s, right: -5 * s, bottom: -5 * s }}
          >
            <g transform="translate(12,12)">
              {[0, 72, 144, 216, 288].map((a) => (
                <ellipse key={a} cx="0" cy="-5" rx="2.8" ry="4.5" fill="#EC4899" stroke="#9D174D" strokeWidth="0.9" transform={`rotate(${a})`} />
              ))}
              <circle r="2.2" fill="#FEF08A" />
            </g>
          </svg>
        </>
      );

    case 'chill_croc':
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 56 26"
          className="pointer-events-none absolute z-[3]"
          style={{ width: 42 * s, height: 20 * s, right: 6 * s, top: -12 * s }}
        >
          <circle cx="14" cy="17" r="7.5" fill="#FFFFFF" stroke="#3B4B9E" strokeWidth="1.6" />
          <circle cx="15" cy="17" r="3" fill="#1E293B" />
          <circle cx="29" cy="17" r="7.5" fill="#FFFFFF" stroke="#3B4B9E" strokeWidth="1.6" />
          <circle cx="28" cy="17" r="3" fill="#1E293B" />
          <path d="M18 11C21 2 39 2 43 11Z" fill="#EF4444" stroke="#991B1B" strokeWidth="1.4" />
          <rect x="33" y="9.5" width="16" height="4" rx="2" fill="#DC2626" stroke="#991B1B" strokeWidth="1.2" />
        </svg>
      );

    case 'sunny_duck':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 44 26"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 34 * s, height: 20 * s, right: 4 * s, top: -12 * s }}
          >
            <circle cx="12" cy="16" r="7" fill="#4ADE80" stroke="#166534" strokeWidth="1.4" />
            <circle cx="9.5" cy="11" r="2.6" fill="#FFFFFF" stroke="#166534" strokeWidth="1" />
            <circle cx="14.5" cy="11" r="2.6" fill="#FFFFFF" stroke="#166534" strokeWidth="1" />
            <circle cx="9.5" cy="11" r="1.2" fill="#111827" />
            <circle cx="14.5" cy="11" r="1.2" fill="#111827" />
            <circle cx="30" cy="16" r="6.5" fill="#FDE047" stroke="#A16207" strokeWidth="1.4" />
            <circle cx="28.5" cy="15" r="1.2" fill="#3B3006" />
            <path d="M35 16L42 18L35 20Z" fill="#FB923C" stroke="#9A3412" strokeWidth="1" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 14"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 20 * s, height: 11 * s, left: -4 * s, bottom: -4 * s }}
          >
            <ellipse cx="12" cy="8" rx="9" ry="5" fill="#7DD3FC" opacity="0.95" />
            <circle cx="6" cy="6" r="3.5" fill="#BAE6FD" />
          </svg>
        </>
      );

    case 'sleepy_capy':
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 36 24"
          className="pointer-events-none absolute z-[3]"
          style={{ width: 28 * s, height: 19 * s, left: 8 * s, top: -11 * s }}
        >
          <ellipse cx="9" cy="16" rx="4.5" ry="5" fill="#8C5B32" stroke="#5A391E" strokeWidth="1.3" />
          <ellipse cx="27" cy="16" rx="4.5" ry="5" fill="#8C5B32" stroke="#5A391E" strokeWidth="1.3" />
          <circle cx="18" cy="13" r="6.5" fill="#F97316" stroke="#9A3412" strokeWidth="1.4" />
          <path d="M18 6C21 3 25 4 23 8Z" fill="#65A30D" />
          <circle cx="15.5" cy="11.5" r="1.4" fill="#FFEDD5" opacity="0.7" />
        </svg>
      );

    case 'pond_frog':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 58 20"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 46 * s, height: 16 * s, left: '50%', top: -9 * s, transform: 'translateX(-50%)' }}
          >
            <circle cx="14" cy="10" r="8" fill="#139A56" stroke="#085C31" strokeWidth="1.6" />
            <circle cx="14" cy="10" r="4.5" fill="#FFFFFF" />
            <circle cx="14" cy="10" r="2.2" fill="#0F172A" />
            <circle cx="44" cy="10" r="8" fill="#139A56" stroke="#085C31" strokeWidth="1.6" />
            <circle cx="44" cy="10" r="4.5" fill="#FFFFFF" />
            <circle cx="44" cy="10" r="2.2" fill="#0F172A" />
          </svg>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute z-[3] rounded-full"
            style={{ height: 4 * s, left: 10, right: 10, bottom: -2 * s, backgroundColor: '#F97316' }}
          />
        </>
      );

    case 'cat_dog_pals':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 36 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 28 * s, height: 22 * s, left: 6 * s, top: -13 * s }}
          >
            <path d="M6 16L4 5L14 11Z" fill="#F2994A" stroke="#78350F" strokeWidth="1.3" />
            <path d="M30 16L32 5L22 11Z" fill="#F2994A" stroke="#78350F" strokeWidth="1.3" />
            <ellipse cx="18" cy="18" rx="12" ry="9" fill="#F7B267" stroke="#78350F" strokeWidth="1.4" />
            <circle cx="13.5" cy="17" r="1.5" fill="#3B2314" />
            <circle cx="22.5" cy="17" r="1.5" fill="#3B2314" />
            <path d="M16 21L18 22.5L20 21" stroke="#78350F" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 36 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 28 * s, height: 22 * s, right: 6 * s, top: -12 * s }}
          >
            <ellipse cx="7" cy="17" rx="4.5" ry="7" fill="#5D9CC2" stroke="#1E3A5F" strokeWidth="1.3" />
            <ellipse cx="29" cy="17" rx="4.5" ry="7" fill="#5D9CC2" stroke="#1E3A5F" strokeWidth="1.3" />
            <ellipse cx="18" cy="16" rx="11" ry="9" fill="#89C2E3" stroke="#1E3A5F" strokeWidth="1.4" />
            <circle cx="14" cy="15.5" r="1.5" fill="#1E293B" />
            <circle cx="22" cy="15.5" r="1.5" fill="#1E293B" />
            <ellipse cx="18" cy="19.5" rx="2.6" ry="1.8" fill="#1E293B" />
          </svg>
        </>
      );

    case 'long_dachshund':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 36 32"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 28 * s, height: 24 * s, left: -12 * s, top: -4 * s }}
          >
            <ellipse cx="21" cy="16" rx="10" ry="8.5" fill="#8E5B37" stroke="#472814" strokeWidth="1.5" />
            <ellipse cx="8" cy="17" rx="6" ry="4" fill="#A66D42" stroke="#472814" strokeWidth="1.4" />
            <circle cx="3.5" cy="16" r="2.2" fill="#29160A" />
            <ellipse cx="24" cy="19" rx="4.5" ry="8" fill="#5E381E" stroke="#361E0E" strokeWidth="1.4" />
            <circle cx="15.5" cy="13.5" r="1.7" fill="#1F1209" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 14 * s, height: 14 * s, right: -8 * s, top: 2 * s }}
          >
            <path d="M2 12C8 10 13 6 14 2" stroke="#6E4427" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          </svg>
        </>
      );

    case 'mint_dino':
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 36 38"
          className="pointer-events-none absolute z-[3]"
          style={{ width: 26 * s, height: 28 * s, left: -10 * s, top: -6 * s }}
        >
          <circle cx="15" cy="10" r="5" fill="#FFFFFF" stroke="#2F7D9D" strokeWidth="1.5" />
          <circle cx="14.5" cy="10" r="2.2" fill="#0F172A" />
          <circle cx="24" cy="9" r="5" fill="#FFFFFF" stroke="#2F7D9D" strokeWidth="1.5" />
          <circle cx="23.5" cy="9" r="2.2" fill="#0F172A" />
          <rect x="8" y="16" width="12" height="16" rx="4" fill="#1E4B63" stroke="#2F7D9D" strokeWidth="1.4" />
          <path d="M10 18L13 21L16 18M10 30L13 27L16 30" fill="#FFFFFF" />
        </svg>
      );

    case 'chimney_festive':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 36 42"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 28 * s, height: 32 * s, right: -7 * s, top: -11 * s }}
          >
            <rect x="7" y="19" width="22" height="18" rx="2" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="1.5" />
            <line x1="7" y1="25" x2="29" y2="25" stroke="#FCA5A5" strokeWidth="1.2" />
            <line x1="7" y1="31" x2="29" y2="31" stroke="#FCA5A5" strokeWidth="1.2" />
            <rect x="5" y="15" width="26" height="5" rx="2.5" fill="#FFFFFF" stroke="#991B1B" strokeWidth="1.3" />
            <circle cx="18" cy="11" r="6" fill="#FDE2C8" stroke="#7C2D12" strokeWidth="1.2" />
            <path d="M11 9C13 1 23 1 26 9Z" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1.2" />
            <circle cx="27" cy="6" r="2.6" fill="#FFFFFF" stroke="#991B1B" strokeWidth="1" />
            <circle cx="16" cy="11" r="1" fill="#1F2937" />
            <circle cx="20" cy="11" r="1" fill="#1F2937" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 22 18"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 17 * s, height: 14 * s, left: -4 * s, top: -6 * s }}
          >
            <path d="M2 12C8 4 16 4 20 12" fill="none" stroke="#15803D" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="11" cy="7" r="2.5" fill="#DC2626" />
          </svg>
        </>
      );

    case 'cozy_elf':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 28 24"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 22 * s, height: 18 * s, left: -6 * s, top: -7 * s }}
          >
            <circle cx="12" cy="12" r="5" fill="#F59E0B" stroke="#92400E" strokeWidth="1.3" />
            <circle cx="10.5" cy="10.5" r="1.4" fill="#FEF3C7" />
            <circle cx="20" cy="10" r="3" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1.1" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 32 22"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 26 * s, height: 18 * s, right: -4 * s, bottom: -8 * s }}
          >
            <path d="M6 4V14C6 18 14 19 16 14" stroke="#DC2626" strokeWidth="5" strokeLinecap="round" fill="none" />
            <path d="M20 4V14C20 18 28 19 30 14" stroke="#15803D" strokeWidth="5" strokeLinecap="round" fill="none" />
          </svg>
        </>
      );

    case 'snow_buddy':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 34 40"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 26 * s, height: 30 * s, right: -8 * s, bottom: -4 * s }}
          >
            <circle cx="17" cy="28" r="9.5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.5" />
            <circle cx="17" cy="15" r="7" fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.5" />
            <path d="M10 21H24" stroke="#EF4444" strokeWidth="3.2" strokeLinecap="round" />
            <circle cx="15" cy="14" r="1.2" fill="#0F172A" />
            <circle cx="19" cy="14" r="1.2" fill="#0F172A" />
            <path d="M17 15.5L22 17L17 18Z" fill="#F97316" />
            <path d="M11 10C13 4 21 4 23 10Z" fill="#DC2626" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 22 22"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 16 * s, height: 16 * s, left: -5 * s, bottom: -4 * s }}
          >
            <path d="M11 2V20M2 11H20M5 5L17 17M17 5L5 17" stroke="#60A5FA" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </>
      );

    case 'reindeer_warm':
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 38 40"
          className="pointer-events-none absolute z-[3]"
          style={{ width: 28 * s, height: 30 * s, left: -10 * s, top: -11 * s }}
        >
          <path d="M12 14L8 4M10 9L5 8M26 14L30 4M28 9L33 8" stroke="#6B4226" strokeWidth="2.4" strokeLinecap="round" />
          <ellipse cx="19" cy="21" rx="10" ry="9" fill="#9A6B40" stroke="#5A391E" strokeWidth="1.5" />
          <rect x="9" y="27" width="20" height="6" rx="3" fill="#2F6F4E" stroke="#18422C" strokeWidth="1.2" />
          <circle cx="15.5" cy="19.5" r="1.4" fill="#1F1209" />
          <circle cx="22.5" cy="19.5" r="1.4" fill="#1F1209" />
          <circle cx="19" cy="23.5" r="2.6" fill="#DC2626" />
        </svg>
      );

    case 'obsidian_panther':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 32 36"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 24 * s, height: 27 * s, left: -10 * s, top: '50%', transform: 'translateY(-50%)' }}
          >
            <polygon points="16,2 28,9 26,25 16,34 6,25 4,9" fill="#111118" stroke="#C9A227" strokeWidth="1.8" />
            <polygon points="16,8 22,12 20,23 16,28 12,23 10,12" fill="none" stroke="#A855F7" strokeWidth="1.4" />
            <path d="M10 15L14 17M22 15L18 17" stroke="#E9D5FF" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute z-[3] rounded-sm"
            style={{ width: 10 * s, height: 3 * s, right: 6, top: -1.5, backgroundColor: '#C9A227' }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute z-[3] rounded-sm"
            style={{ width: 10 * s, height: 3 * s, right: 6, bottom: -1.5, backgroundColor: '#A855F7' }}
          />
        </>
      );

    case 'storm_hammer':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 30 34"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 22 * s, height: 25 * s, left: -9 * s, top: -7 * s }}
          >
            <path d="M17 2L6 18H14L12 32L24 14H16L17 2Z" fill="#38BDF8" stroke="#0369A1" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute z-[3] rounded-full"
            style={{ width: 6 * s, height: 6 * s, right: -2, top: -2, backgroundColor: '#B45309', border: '1px solid #FDE68A' }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute z-[3] rounded-full"
            style={{ width: 6 * s, height: 6 * s, right: -2, bottom: -2, backgroundColor: '#0EA5E9', border: '1px solid #E0F2FE' }}
          />
        </>
      );

    case 'aqua_shield':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 20 * s, height: 20 * s, left: -7 * s, top: -7 * s }}
          >
            <polygon points="14,2 24,8 24,20 14,26 4,20 4,8" fill="#0284C7" stroke="#E0F2FE" strokeWidth="1.6" />
            <circle cx="14" cy="14" r="4" fill="#FFFFFF" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 14 * s, height: 14 * s, right: -4 * s, bottom: -4 * s }}
          >
            <polygon points="10,1 18,10 10,19 2,10" fill="#94A3B8" stroke="#0284C7" strokeWidth="1.3" />
          </svg>
        </>
      );

    case 'cosmic_star':
      return (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="pointer-events-none absolute z-[3]"
            style={{ width: 22 * s, height: 22 * s, left: -8 * s, top: -8 * s }}
          >
            <circle cx="14" cy="14" r="12" fill="#B91C1C" stroke="#FDE047" strokeWidth="1.6" />
            <circle cx="14" cy="14" r="8" fill="#1D4ED8" stroke="#F8FAFC" strokeWidth="1.4" />
            <polygon points="14,8 15.8,12.2 20.4,12.5 16.9,15.5 18,20 14,17.5 10,20 11.1,15.5 7.6,12.5 12.2,12.2" fill="#FDE047" />
          </svg>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute z-[3] rounded-sm"
            style={{ width: 10 * s, height: 3 * s, right: 6, bottom: -1.5, backgroundColor: '#F59E0B' }}
          />
        </>
      );

    default:
      return null;
  }
};
