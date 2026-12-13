import React from 'react';

function isLightHex(hex?: string | null): boolean {
  if (!hex || !hex.startsWith('#')) return false;
  const raw = hex.slice(1);
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw.slice(0, 6);
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.65;
}

export function TeamBadge({
  name,
  shortCode,
  colorHex,
  logoUrl,
  size = 'md',
}: {
  name: string;
  shortCode?: string | null;
  colorHex?: string | null;
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim = size === 'sm' ? 'h-6 w-6 text-[9px]' : size === 'lg' ? 'h-11 w-11 text-xs' : 'h-8 w-8 text-[10px]';
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        className={`${dim} rounded-lg border border-slate-200 bg-white object-cover shrink-0`}
      />
    );
  }
  const light = isLightHex(colorHex);
  return (
    <span
      className={`${dim} inline-flex items-center justify-center rounded-lg border font-black shrink-0 ${
        light ? 'border-slate-300 text-navy' : 'border-slate-200 text-white'
      }`}
      style={{ backgroundColor: colorHex || '#142B4A' }}
      aria-hidden="true"
    >
      {(shortCode || name.slice(0, 3)).toUpperCase()}
    </span>
  );
}
