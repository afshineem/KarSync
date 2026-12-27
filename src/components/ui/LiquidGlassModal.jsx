import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * KarSync Single-Source-of-Truth Apple Liquid Glass Modal Shell
 *
 * Design Spec:
 * - Floating window on both desktop (centered, max-h-[90dvh], rounded-[32px])
 *   and mobile (8px breathing rim, max-h-[92dvh], rounded-[28px]).
 * - Exact Navbar Liquid Glass outer surface (.ks-glass-shell) over a light,
 *   non-blurry backdrop (.ks-glass-backdrop) so underlying content & colors
 *   shine vibrantly through the glass.
 * - Neutral pure-Apple glass surface; category accent color applies ONLY to
 *   the 44px header squircle icon (and modal's own primary action button).
 * - Seamless translucent header (.ks-glass-header) & sticky bottom dock (.ks-glass-footer).
 * - Built-in portal, body scroll lock, Escape key, and click-outside dismissal.
 */

const SIZE_CLASSES = {
  sm: 'max-w-lg',
  md: 'max-w-2xl',
  lg: 'max-w-5xl',
  xl: 'max-w-6xl',
  '2xl': 'max-w-7xl'
};

const ACCENT_ICON_CLASSES = {
  sky: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/30',
  blue: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/30',
  rose: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-lg shadow-rose-500/30',
  amber: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-lg shadow-amber-500/30',
  emerald: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/30',
  indigo: 'bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30',
  purple: 'bg-gradient-to-br from-purple-500 to-fuchsia-600 text-white shadow-lg shadow-purple-500/30',
  slate: 'bg-gradient-to-br from-slate-700 to-slate-900 dark:from-slate-600 dark:to-slate-800 text-white shadow-lg shadow-slate-500/25'
};

const ACCENT_BADGE_CLASSES = {
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-400/30',
  blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-400/30',
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-400/30',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-400/30',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-400/30',
  indigo: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-400/30',
  purple: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-400/30',
  slate: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-400/30'
};

let openGlassModalCount = 0;

export function LiquidGlassModal({
  isOpen = true,
  onClose,
  dir,
  size = 'xl',
  accent = 'sky',
  icon: Icon = null,
  customIcon = null,
  title = '',
  badge = null,
  subtitle = '',
  headerExtra = null,
  headerBelow = null,
  hideHeader = false,
  footer = null,
  zIndexClass = 'z-[100]',
  closeOnBackdrop = true,
  closeOnEscape = true,
  closeLabel = 'Close',
  rootClassName = '',
  shellClassName = '',
  bodyClassName = '',
  bodyRef = null,
  shellRef = null,
  children
}) {
  // Body scroll lock (safe with nested modals)
  useEffect(() => {
    if (!isOpen) return undefined;
    openGlassModalCount += 1;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      openGlassModalCount = Math.max(0, openGlassModalCount - 1);
      if (openGlassModalCount === 0) {
        document.body.style.overflow = prevOverflow || '';
      }
    };
  }, [isOpen]);

  // Escape key close handler
  useEffect(() => {
    if (!isOpen || !closeOnEscape || !onClose) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeOnEscape, onClose]);

  if (!isOpen) return null;

  const sizeCls = SIZE_CLASSES[size] || SIZE_CLASSES.xl;
  const iconAccentCls = ACCENT_ICON_CLASSES[accent] || ACCENT_ICON_CLASSES.sky;
  const badgeAccentCls = ACCENT_BADGE_CLASSES[accent] || ACCENT_BADGE_CLASSES.sky;

  const modalNode = (
    <div
      dir={dir}
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (closeOnBackdrop && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className={`fixed inset-0 ${zIndexClass} ks-glass-backdrop flex items-center justify-center p-2 sm:p-5 md:p-6 overflow-hidden ${rootClassName}`}
    >
      <div
        ref={shellRef}
        onClick={(e) => e.stopPropagation()}
        className={`relative w-[calc(100vw-1rem)] sm:w-full ${sizeCls} max-h-[92dvh] sm:max-h-[90dvh] rounded-[28px] sm:rounded-[32px] ks-glass-shell flex flex-col overflow-hidden animate-in zoom-in-95 fade-in duration-200 ${shellClassName}`}
      >
        {/* Standardized Liquid Glass Header */}
        {!hideHeader && (
          <header className="shrink-0 ks-glass-header z-20">
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3">
              {/* Start: Category Squircle Icon + Title/Badge/Subtitle */}
              <div className="flex items-center gap-3 min-w-0">
                {(Icon || customIcon) && (
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${iconAccentCls}`}>
                    {customIcon ? customIcon : <Icon className="w-5.5 h-5.5" />}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white truncate">
                      {title}
                    </h2>
                    {badge && (
                      typeof badge === 'string' ? (
                        <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border backdrop-blur-md truncate max-w-[180px] ${badgeAccentCls}`}>
                          {badge}
                        </span>
                      ) : (
                        badge
                      )
                    )}
                  </div>
                  {subtitle && (
                    <p className="text-xs text-slate-600 dark:text-slate-300/80 mt-0.5 truncate">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>

              {/* End: Optional Header Controls + Uniform Glass Close Button */}
              <div className="flex items-center gap-2 shrink-0">
                {headerExtra}
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={closeLabel}
                    title={closeLabel}
                    className="ks-glass-close-btn"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {headerBelow && (
              <div className="px-4 sm:px-6 pb-3 pt-0.5">
                {headerBelow}
              </div>
            )}
          </header>
        )}

        {/* Scrollable Content Body */}
        <div
          ref={bodyRef}
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${bodyClassName}`}
        >
          {children}
        </div>

        {/* Standardized Sticky Liquid Glass Footer Dock */}
        {footer && (
          <footer className="shrink-0 ks-glass-footer px-4 sm:px-6 py-3.5 z-20">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}

export default LiquidGlassModal;
