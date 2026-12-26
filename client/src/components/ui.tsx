import { MascotHead } from './CoinMascot';

/** Drawn tick for "All settled up". The stroke draws itself in unless motion is reduced. */
export function DrawnCheck() {
  return (
    <svg
      className="drawn-check"
      viewBox="0 0 36 36"
      width="36"
      height="36"
      aria-hidden="true"
      focusable="false"
    >
      <circle className="drawn-check-ring" cx="18" cy="18" r="15.5" pathLength="1" />
      <path className="drawn-check-mark" d="M11 18.6l4.6 4.7 9.4-10.4" pathLength="1" />
    </svg>
  );
}

/** Thin progress bar shown inside a primary button while a save runs. */
export function ButtonProgress() {
  return <span className="button-progress" aria-hidden="true" />;
}

/** Logo: the coin mascot head next to "Settled" in Baloo 2. It hops and flips once on load and on hover. */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={`brand${className ? ` ${className}` : ''}`}>
      <MascotHead className="brand-head" />
      <span className="brand-word">Settled</span>
    </span>
  );
}

interface SkeletonRowsProps {
  rows?: number;
  label: string;
}

/** Loading placeholder rows, with a spoken status for screen readers. */
export function SkeletonRows({ rows = 3, label }: SkeletonRowsProps) {
  return (
    <div className="skeleton-block" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton-row" aria-hidden="true">
          <span className="skeleton skeleton-line skeleton-line-main" />
          <span className="skeleton skeleton-line skeleton-line-short" />
        </div>
      ))}
    </div>
  );
}
