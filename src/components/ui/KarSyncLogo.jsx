import React from 'react';

/**
 * Reusable KarSync brand mark & horizontal lockup.
 * - variant: 'color' (default, light/dark adaptive) | 'mono' (ink-friendly monochrome for print) | 'dark' (forced light text on dark cards)
 * - showWordmark: renders the horizontal icon + "KarSync" lockup
 */
export function KarSyncLogo({
  size = 36,
  variant = 'color',
  showWordmark = false,
  wordmarkClassName = '',
  className = '',
  iconClassName = ''
}) {
  const isMono = variant === 'mono';
  const isForcedDark = variant === 'dark';

  const karTextCls = isMono
    ? 'text-slate-950'
    : isForcedDark
    ? 'text-white'
    : 'text-[#0F1E36] dark:text-white';

  const syncTextCls = isMono
    ? 'text-slate-600'
    : isForcedDark
    ? 'text-[#2DD4BF]'
    : 'text-[#0D9488] dark:text-[#2DD4BF]';

  const ringCls = isMono
    ? ''
    : isForcedDark
    ? 'ring-1 ring-white/15 rounded-[23%]'
    : 'dark:ring-1 dark:ring-white/15 rounded-[23%]';

  const iconSvg = (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      width={size}
      height={size}
      className={`shrink-0 block ${ringCls} ${iconClassName}`}
      aria-hidden="true"
    >
      {isMono ? (
        <>
          <rect
            x="6"
            y="6"
            width="116"
            height="116"
            rx="26"
            fill="#FFFFFF"
            stroke="#0F172A"
            strokeWidth="5"
          />
          <g transform="translate(64 66) rotate(-45) translate(-44 -28)">
            <rect x="12" y="4" width="16" height="36" rx="1.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="3.5" />
            <rect x="30" y="22" width="48" height="16" rx="1.5" fill="#0F172A" />
            <rect x="16" y="42" width="38" height="16" rx="1.5" fill="#64748B" />
          </g>
        </>
      ) : (
        <>
          <rect x="4" y="4" width="120" height="120" rx="28" fill="#0F1E36" />
          <g transform="translate(64 66) rotate(-45) translate(-44 -28)">
            <rect x="12" y="4" width="16" height="36" rx="1.5" fill="#FFFFFF" />
            <rect x="30" y="22" width="48" height="16" rx="1.5" fill="#14B8A6" />
            <rect x="16" y="42" width="38" height="16" rx="1.5" fill="#10B981" />
          </g>
        </>
      )}
    </svg>
  );

  if (!showWordmark) {
    return iconSvg;
  }

  return (
    <span dir="ltr" className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {iconSvg}
      <span
        className={`font-black tracking-tight leading-none ${wordmarkClassName || 'text-xl'}`}
        style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}
      >
        <span className={karTextCls}>Kar</span>
        <span className={syncTextCls}>Sync</span>
      </span>
    </span>
  );
}

export default KarSyncLogo;
