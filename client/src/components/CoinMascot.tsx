export type CoinMood = 'wave' | 'worried' | 'asleep' | 'celebrating';

const INK = '#06281F';
const GOLD = '#F2C14E';
const CREAM = '#FFF4DC';
const MINT = '#8FD6B0';
const CORAL = '#F28B74';

function Arm({ d, handX, handY }: { d: string; handX: number; handY: number }) {
  return (
    <>
      <path d={d} fill="none" stroke={CREAM} strokeWidth="7" strokeLinecap="round" />
      <circle cx={handX} cy={handY} r="8" fill={GOLD} stroke={INK} strokeWidth="4" />
    </>
  );
}

/**
 * Settled's coin mascot: a round gold coin with a face.
 * wave = happy / gets back, worried = owes, asleep = empty, celebrating = all settled.
 */
export function CoinMascot({ mood }: { mood: CoinMood }) {
  return (
    <svg
      className={`coin-mascot coin-mascot-${mood}`}
      viewBox="0 0 140 132"
      aria-hidden="true"
      focusable="false"
    >
      {mood === 'celebrating' && (
        <g>
          <circle cx="10" cy="18" r="3.2" fill={MINT} />
          <circle cx="132" cy="16" r="3.2" fill={CORAL} />
          <circle cx="30" cy="8" r="2.6" fill={GOLD} />
          <rect x="112" y="4" width="7" height="7" rx="1.5" fill={CREAM} transform="rotate(18 115 7)" />
          <rect x="58" y="4" width="6" height="6" rx="1.5" fill={CORAL} transform="rotate(-14 61 7)" />
          <path d="M6 44 l6 3 M134 42 l-6 3" stroke={CREAM} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}

      {mood === 'asleep' && (
        <g fill="none" stroke={CREAM} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M104 34 h10 l-10 13 h10" />
          <path d="M118 16 h8 l-8 10 h8" />
        </g>
      )}

      {mood === 'worried' && (
        <path
          d="M112 34 C 118 42 119 47 113 50 C 107 47 108 42 112 34 Z"
          fill={MINT}
          stroke={INK}
          strokeWidth="3"
        />
      )}

      {mood === 'wave' && <Arm d="M34 62 Q22 52 18 36" handX={17} handY={31} />}
      {mood === 'wave' && (
        <g fill="none" stroke={CREAM} strokeWidth="4" strokeLinecap="round">
          <path d="M6 30 l-4 -3" />
          <path d="M13 18 l-1 -5" />
          <path d="M25 15 l3 -4" />
        </g>
      )}
      {mood === 'wave' && <Arm d="M106 72 Q118 80 123 88" handX={124} handY={90} />}

      {mood === 'worried' && <Arm d="M36 56 Q40 46 49 42" handX={51} handY={41} />}
      {mood === 'worried' && <Arm d="M104 56 Q100 46 91 42" handX={89} handY={41} />}

      {mood === 'celebrating' && <Arm d="M34 58 Q20 46 15 30" handX={14} handY={26} />}
      {mood === 'celebrating' && <Arm d="M106 58 Q120 46 125 30" handX={126} handY={26} />}

      <circle cx="70" cy="66" r="44" fill={GOLD} stroke={INK} strokeWidth="5" />
      <circle cx="70" cy="66" r="35" fill="none" stroke="#C99A34" strokeWidth="2.6" />
      <text
        x="70"
        y="50"
        textAnchor="middle"
        fontSize="15"
        fontWeight="800"
        fill={INK}
        fontFamily="'Baloo 2', 'Manrope', sans-serif"
      >
        ₹
      </text>

      {mood === 'wave' && (
        <g>
          <circle cx="56" cy="66" r="4.6" fill={INK} />
          <circle cx="84" cy="66" r="4.6" fill={INK} />
          <path
            d="M55 79 Q70 94 85 79"
            fill="none"
            stroke={INK}
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
      )}

      {mood === 'worried' && (
        <g>
          <path d="M48 57 L62 62" stroke={INK} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M92 57 L78 62" stroke={INK} strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="56" cy="69" r="4.4" fill={INK} />
          <circle cx="84" cy="69" r="4.4" fill={INK} />
          <path
            d="M57 88 Q62 83 67 88 T77 88 T84 86"
            fill="none"
            stroke={INK}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {mood === 'asleep' && (
        <g>
          <path
            d="M50 68 Q56 74 62 68"
            fill="none"
            stroke={INK}
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path
            d="M78 68 Q84 74 90 68"
            fill="none"
            stroke={INK}
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <circle cx="70" cy="86" r="4.6" fill={INK} />
        </g>
      )}

      {mood === 'celebrating' && (
        <g>
          <path
            d="M50 67 Q56 59 62 67"
            fill="none"
            stroke={INK}
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M78 67 Q84 59 90 67"
            fill="none"
            stroke={INK}
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path d="M54 78 Q70 100 86 78 Z" fill={INK} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          <path d="M62 87 Q70 93 78 87" fill="none" stroke={CORAL} strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
