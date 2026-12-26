import type { CSSProperties } from 'react';

const FRONT_WAVE =
  'M0,0 H1440 V44 C1392,58 1344,62 1296,50 C1248,38 1200,34 1152,46 C1104,58 1056,64 1008,52 C960,40 912,38 864,50 C816,62 768,64 720,52 C672,40 624,38 576,50 C528,62 480,64 432,52 C384,40 336,38 288,50 C240,62 192,64 144,52 C96,40 48,42 0,52 Z';
const BACK_WAVE =
  'M0,0 H1440 V64 C1392,82 1344,86 1296,74 C1248,62 1200,58 1152,70 C1104,82 1056,90 1008,78 C960,66 912,62 864,74 C816,86 768,90 720,78 C672,66 624,62 576,74 C528,86 480,90 432,78 C384,66 336,62 288,74 C240,86 192,90 144,78 C96,66 48,66 0,78 Z';
const CUT_WAVE =
  'M0,84 C48,90 96,92 144,88 C192,84 240,82 288,86 C336,90 384,92 432,88 C480,84 528,82 576,86 C624,90 672,92 720,88 C768,84 816,82 864,86 C912,90 960,92 1008,88 C1056,84 1104,82 1152,86 C1200,90 1248,92 1296,88 C1344,84 1392,84 1440,86 L1440,92 L0,92 Z';

interface HeroWavesProps {
  /** Fills the space below the waves, so they blend into the surface below (card or page). Leave empty for a see-through wavy edge. */
  fill?: string;
}

/**
 * Layered wavy edge for emerald header blocks: an emerald front wave and a deep emerald back wave.
 * When it sits below a header inside .hero-stack, the header shadow follows this wavy edge.
 */
export function HeroWaves({ fill }: HeroWavesProps) {
  const cutStyle = fill ? ({ fill } as CSSProperties) : undefined;
  return (
    <svg
      className="hero-waves"
      viewBox="0 0 1440 92"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path className="hero-wave-back" fill="var(--emerald-deep)" d={BACK_WAVE} />
      <path className="hero-wave-front" fill="var(--emerald)" d={FRONT_WAVE} />
      {fill && <path className="hero-wave-cut" style={cutStyle} d={CUT_WAVE} />}
    </svg>
  );
}

function coinTicks(cx: number, cy: number, r: number) {
  const ticks = [];
  for (let angle = 0; angle < 360; angle += 20) {
    const rad = (angle * Math.PI) / 180;
    const x1 = cx + Math.cos(rad) * r;
    const y1 = cy + Math.sin(rad) * r;
    const x2 = cx + Math.cos(rad) * (r + 13);
    const y2 = cy + Math.sin(rad) * (r + 13);
    ticks.push(
      <line
        key={angle}
        x1={x1.toFixed(1)}
        y1={y1.toFixed(1)}
        x2={x2.toFixed(1)}
        y2={y2.toFixed(1)}
      />,
    );
  }
  return ticks;
}

/** Large faint coin shapes for the emerald header background. */
export function HeroCoins() {
  return (
    <div className="hero-decor" aria-hidden="true">
      <svg viewBox="0 0 900 320" preserveAspectRatio="xMidYMid slice" focusable="false">
        <g fill="none" stroke="currentColor" strokeLinecap="round">
          <g className="hero-coin hero-coin-a">
            <circle cx="720" cy="48" r="118" strokeWidth="10" />
            <circle cx="720" cy="48" r="86" strokeWidth="6" />
            <g strokeWidth="6">{coinTicks(720, 48, 118)}</g>
          </g>
          <g className="hero-coin hero-coin-b">
            <circle cx="70" cy="268" r="104" strokeWidth="10" />
            <circle cx="70" cy="268" r="74" strokeWidth="6" />
            <g strokeWidth="6">{coinTicks(70, 268, 104)}</g>
          </g>
        </g>
      </svg>
    </div>
  );
}
