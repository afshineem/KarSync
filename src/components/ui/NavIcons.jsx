import React, { useId } from 'react';

/**
 * Custom Dual-State Navigation Icons (Apple SF Symbols Paradigm)
 * - Inactive: refined thin-stroke Outline (strokeWidth 1.8)
 * - Active: crisp Solid silhouette with negative-space inner cutouts
 * Zero hardcoded SVG mask IDs (uses React.useId) so desktop & mobile docks never collide.
 */

export function DashboardNavIcon({ active = false, className = 'w-5 h-5' }) {
  if (active) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <rect x="3" y="3" width="7.75" height="9.75" rx="2.4" />
        <rect x="13.25" y="3" width="7.75" height="5.75" rx="2.4" />
        <rect x="13.25" y="11.25" width="7.75" height="9.75" rx="2.4" />
        <rect x="3" y="15.25" width="7.75" height="5.75" rx="2.4" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3.25" y="3.25" width="7.25" height="9.25" rx="2" />
      <rect x="13.5" y="3.25" width="7.25" height="5.25" rx="2" />
      <rect x="13.5" y="11.5" width="7.25" height="9.25" rx="2" />
      <rect x="3.25" y="15.5" width="7.25" height="5.25" rx="2" />
    </svg>
  );
}

export function CalendarNavIcon({ active = false, className = 'w-5 h-5' }) {
  if (active) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        {/* Top binding pins */}
        <rect x="7.1" y="2.2" width="1.9" height="3.4" rx="0.95" />
        <rect x="15" y="2.2" width="1.9" height="3.4" rx="0.95" />
        {/* Solid top header cap */}
        <path d="M6.2 4.6H17.8A3.2 3.2 0 0 1 21 7.8V9.1H3V7.8A3.2 3.2 0 0 1 6.2 4.6Z" />
        {/* Solid lower body with clean negative-space date cutouts (evenodd) */}
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M3 10.5H21V18A3.2 3.2 0 0 1 17.8 21.2H6.2A3.2 3.2 0 0 1 3 18V10.5ZM8.65 13.8A1.15 1.15 0 1 0 6.35 13.8A1.15 1.15 0 1 0 8.65 13.8ZM13.15 13.8A1.15 1.15 0 1 0 10.85 13.8A1.15 1.15 0 1 0 13.15 13.8ZM17.65 13.8A1.15 1.15 0 1 0 15.35 13.8A1.15 1.15 0 1 0 17.65 13.8ZM8.65 17.55A1.15 1.15 0 1 0 6.35 17.55A1.15 1.15 0 1 0 8.65 17.55ZM13.15 17.55A1.15 1.15 0 1 0 10.85 17.55A1.15 1.15 0 1 0 13.15 17.55Z"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 2.75v2.75" />
      <path d="M16 2.75v2.75" />
      <rect x="3.25" y="4.75" width="17.5" height="16" rx="2.8" />
      <path d="M3.25 9.75h17.5" />
      <circle cx="8" cy="13.75" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="12" cy="13.75" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="16" cy="13.75" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="8" cy="17.25" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="12" cy="17.25" r="0.75" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function OperationsNavIcon({ active = false, className = 'w-5 h-5' }) {
  if (active) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        {/* Solid ergonomic handle */}
        <path d="M10.95 10.15L13.85 13.05L6.55 20.35A2.15 2.15 0 0 1 3.5 17.3L10.95 10.15Z" />
        {/* Solid hammer head with subtle neck separation */}
        <path d="M9.15 3.15H12.55A6.2 6.2 0 0 1 16.95 4.97L18.5 6.52A2.2 2.2 0 0 1 19.15 8.08V8.25A1.2 1.2 0 0 0 19.5 9.1L21.35 10.95A1.25 1.25 0 0 1 21.35 12.72L19.72 14.35A1.25 1.25 0 0 1 17.95 14.35L16.1 12.5A1.2 1.2 0 0 0 15.25 12.15H14.7L11.85 9.3V8.4A5.5 5.5 0 0 0 10.25 4.5L9.15 3.15Z" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9" />
      <path d="m18 15 4-4" />
      <path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5" />
    </svg>
  );
}

export function ExpensesNavIcon({ active = false, className = 'w-5 h-5' }) {
  const maskId = useId();

  if (active) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width="24" height="24" fill="white" />
            {/* Crisp negative-space currency cutout */}
            <path
              d="M14.35 9.25c0-1.05-.95-1.75-2.35-1.75s-2.35.7-2.35 1.75c0 1.15.95 1.55 2.35 1.95s2.35.8 2.35 2c0 1.05-.95 1.8-2.35 1.8s-2.35-.75-2.35-1.8M12 6.2v11.6"
              fill="none"
              stroke="black"
              strokeWidth="1.95"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </mask>
        </defs>
        <path
          mask={`url(#${maskId})`}
          d="M4.2 3.4A1 1 0 0 1 5.75 2.6L7.5 3.8L9.25 2.6A1 1 0 0 1 10.35 2.6L12 3.75L13.65 2.6A1 1 0 0 1 14.75 2.6L16.5 3.8L18.25 2.6A1 1 0 0 1 19.8 3.4V20.6A1 1 0 0 1 18.25 21.4L16.5 20.2L14.75 21.4A1 1 0 0 1 13.65 21.4L12 20.25L10.35 21.4A1 1 0 0 1 9.25 21.4L7.5 20.2L5.75 21.4A1 1 0 0 1 4.2 20.6V3.4Z"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4.5 2.75v18.5l2.5-1.6 2.5 1.6 2.5-1.6 2.5 1.6 2.5-1.6 2.5 1.6V2.75l-2.5 1.6-2.5-1.6-2.5 1.6-2.5-1.6-2.5 1.6-2.5-1.6Z" />
      <path d="M14.3 9.3c0-1-.9-1.7-2.3-1.7s-2.3.7-2.3 1.7c0 1.1.9 1.5 2.3 1.85s2.3.75 2.3 1.85c0 1-.9 1.7-2.3 1.7s-2.3-.7-2.3-1.7" />
      <path d="M12 6.5v11" />
    </svg>
  );
}

export function AccountingNavIcon({ active = false, className = 'w-5 h-5' }) {
  if (active) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        {/* Solid classical roof pediment */}
        <path d="M11.45 2.55a1.1 1.1 0 0 1 1.1 0l8.1 4.7a.9.9 0 0 1-.45 1.68H3.8a.9.9 0 0 1-.45-1.68l8.1-4.7Z" />
        {/* 4 crisp architectural columns */}
        <rect x="4.8" y="10.2" width="2.2" height="6.8" rx="0.95" />
        <rect x="8.85" y="10.2" width="2.2" height="6.8" rx="0.95" />
        <rect x="12.95" y="10.2" width="2.2" height="6.8" rx="0.95" />
        <rect x="17" y="10.2" width="2.2" height="6.8" rx="0.95" />
        {/* Solid stepped foundation base */}
        <rect x="3" y="18.3" width="18" height="2.7" rx="1.2" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3.25 20.5h17.5" />
      <path d="M6 17.25v-6.5" />
      <path d="M10 17.25v-6.5" />
      <path d="M14 17.25v-6.5" />
      <path d="M18 17.25v-6.5" />
      <path d="M12 2.75 3.5 7.5h17L12 2.75Z" />
    </svg>
  );
}
