import React from 'react';

export default function BrandMark({ className = '' }) {
  return <svg className={`pcaw-mark ${className}`} viewBox="0 0 48 48" role="img" aria-label="PC Anywhere">
    <defs>
      <linearGradient id="pcaw-gradient" x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
        <stop stopColor="#76E4D1" />
        <stop offset="1" stopColor="#5985FF" />
      </linearGradient>
    </defs>
    <rect width="48" height="48" rx="15" fill="#101A2A" />
    <path d="M11 25c0-7 5.3-12 12.5-12h3.4M37 23c0 7-5.3 12-12.5 12h-3.4" fill="none" stroke="url(#pcaw-gradient)" strokeLinecap="round" strokeWidth="3.5" />
    <path d="M18 24h12" stroke="#EAF3FF" strokeLinecap="round" strokeWidth="2.6" />
    <circle cx="12" cy="25" r="3" fill="#72E2D0" />
    <circle cx="36" cy="23" r="3" fill="#86A5FF" />
  </svg>;
}
