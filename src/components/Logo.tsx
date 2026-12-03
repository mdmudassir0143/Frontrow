/** Frontrow mark: four seats, the front-right one lit. Drawn to match the toolbar icon. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <rect width="24" height="24" rx="6" className="fill-ink" />
      <rect x="4" y="6" width="6.5" height="4" rx="1.3" className="fill-paper" opacity=".4" />
      <rect x="13.5" y="6" width="6.5" height="4" rx="1.3" className="fill-paper" opacity=".4" />
      <rect x="4" y="14" width="6.5" height="4" rx="1.3" className="fill-paper" opacity=".9" />
      <rect x="13.5" y="14" width="6.5" height="4" rx="1.3" className="fill-ember" />
    </svg>
  );
}

export function Logo({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Mark size={size} />
      <span className="font-display text-[17px] leading-none tracking-[-0.02em]">Frontrow</span>
    </span>
  );
}
