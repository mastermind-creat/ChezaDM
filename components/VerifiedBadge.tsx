import React from 'react';

interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5',
};

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  size = 'sm',
  showLabel = false,
  className = '',
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1 shrink-0 align-middle ${className}`}
      title="ChezaDM Verified"
      aria-label="ChezaDM Verified"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`${SIZE_MAP[size]} shrink-0`}
        aria-hidden="true"
      >
        <path
          d="M12 2.25l2.37 1.54 2.8-.27 1.24 2.53 2.53 1.24-.27 2.8L21.75 12l-1.54 2.37.27 2.8-2.53 1.24-1.24 2.53-2.8-.27L12 21.75l-2.37-1.54-2.8.27-1.24-2.53-2.53-1.24.27-2.8L2.25 12l1.54-2.37-.27-2.8 2.53-1.24 1.24-2.53 2.8.27L12 2.25z"
          fill="#0EA5E9"
        />
        <path
          d="M8.75 12.25l2.15 2.15 4.45-4.65"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showLabel && (
        <span className="text-[11px] font-semibold text-sky-500">Verified</span>
      )}
    </span>
  );
};
