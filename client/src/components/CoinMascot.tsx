import { useId, type ReactNode } from 'react';

export type CoinMood = 'wave' | 'worried' | 'asleep' | 'celebrating';

const INK = '#06281F';
const GOLD = '#F2C14E';
const GOLD_SHADE = '#D9A53A';
const CREAM = '#FFFDF5';
const PAPER_SHADE = '#EFE6CF';
const SCARF = '#0E7A5B';
const SCARF_SHADE = '#0A5C45';
const CORAL = '#F28B74';
const MINT = '#8FD6B0';

const BODY =
  'M62,86 C78,60 110,52 144,54 C180,56 210,72 226,104 C240,132 240,168 226,194 C210,220 180,228 144,228 C108,228 76,218 58,190 C42,164 44,116 62,86 Z';
const BODY_SHADE = 'M222,120 C228,158 214,194 184,212 C200,188 206,158 204,120 Z';
const BODY_HEAVY = 'M60,186 C76,214 108,228 144,228 C176,228 204,220 222,198';
const BODY_SHINE = 'M112,94 C118,87 130,86 137,92';
const SCARF_BAND =
  'M58,198 C84,218 114,227 142,227 C172,227 202,216 224,198 L231,216 C206,240 176,251 142,251 C109,251 78,240 54,216 Z';

interface CoinCoreProps {
  uid: string;
  face: ReactNode;
  transform?: string;
  outline?: number;
  heavy?: number;
  tickW?: number;
}

function CoinCore({ uid, face, transform = '', outline = 6, heavy = 8.5, tickW = 2.8 }: CoinCoreProps) {
  const scarfId = `${uid}-scarf`;
  const ticks: ReactNode[] = [];
  for (let angle = -162; angle <= 162; angle += 18) {
    ticks.push(<path key={angle} d="M142 59 L142 68" transform={`rotate(${angle} 142 141)`} />);
  }

  return (
    <g transform={transform}>
      <path d={BODY} fill={GOLD} />
      <path d={BODY_SHADE} fill={GOLD_SHADE} />
      <g stroke={INK} strokeWidth={tickW} strokeLinecap="round" fill="none">
        {ticks}
      </g>
      <path d={BODY_SHINE} stroke={CREAM} strokeWidth="5" strokeLinecap="round" fill="none" />
      {face}
      <g transform="rotate(-2 142 141)">
        <defs>
          <clipPath id={scarfId}>
            <path d={SCARF_BAND} />
          </clipPath>
        </defs>
        <path d={SCARF_BAND} fill={SCARF} />
        <g clipPath={`url(#${scarfId})`}>
          <path d="M40,234 C90,252 190,252 246,222 L246,276 L40,276 Z" fill={SCARF_SHADE} />
        </g>
        <path
          d="M74,221 C98,232 124,236 150,235"
          stroke={CREAM}
          strokeWidth="3.2"
          strokeLinecap="round"
          fill="none"
          opacity="0.9"
        />
        <path
          d={SCARF_BAND}
          fill="none"
          stroke={INK}
          strokeWidth={outline - 0.5}
          strokeLinejoin="round"
        />
      </g>
      <path d={BODY} fill="none" stroke={INK} strokeWidth={outline} strokeLinejoin="round" />
      <path d={BODY_HEAVY} fill="none" stroke={INK} strokeWidth={heavy} strokeLinecap="round" />
    </g>
  );
}

function GrinFace() {
  return (
    <>
      <ellipse cx="84" cy="179" rx="14" ry="8.5" fill={CORAL} transform="rotate(-12 84 179)" />
      <ellipse cx="200" cy="179" rx="14" ry="8.5" fill={CORAL} transform="rotate(12 200 179)" />
      <circle cx="106" cy="158" r="7.5" fill={INK} />
      <circle cx="103.4" cy="155" r="2.4" fill={CREAM} />
      <circle cx="178" cy="158" r="7.5" fill={INK} />
      <circle cx="175.4" cy="155" r="2.4" fill={CREAM} />
      <path
        d="M104,178 C118,188 130,190 142,190 C156,190 170,186 180,177 C178,198 164,215 142,216 C120,217 106,200 104,178 Z"
        fill={INK}
        stroke={INK}
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path
        d="M112,185 C128,193 158,192 173,184 L170,192 C156,198 128,198 115,192 Z"
        fill={CREAM}
      />
      <path
        d="M126,205 Q142,196 160,206 Q154,216 142,216 Q130,215 126,205 Z"
        fill={CORAL}
      />
    </>
  );
}

function WorriedFace() {
  return (
    <>
      <ellipse cx="84" cy="181" rx="13" ry="8" fill={CORAL} transform="rotate(-12 84 181)" />
      <ellipse cx="200" cy="181" rx="13" ry="8" fill={CORAL} transform="rotate(12 200 181)" />
      <path
        d="M86,141 Q100,132 115,131"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M198,141 Q184,132 169,131"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="106" cy="163" r="9" fill={INK} />
      <circle cx="102.6" cy="159.6" r="3" fill={CREAM} />
      <circle cx="178" cy="163" r="9" fill={INK} />
      <circle cx="174.6" cy="159.6" r="3" fill={CREAM} />
      <path
        d="M112,194 C122,186 132,198 142,192 C152,186 164,196 174,190 C172,206 160,214 142,214 C124,214 114,206 112,194 Z"
        fill={INK}
        stroke={INK}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        d="M130,206 Q142,199 156,207 Q149,214 142,214 Q134,213 130,206 Z"
        fill={CORAL}
      />
    </>
  );
}

function AsleepFace() {
  return (
    <>
      <ellipse cx="86" cy="181" rx="13" ry="8" fill={CORAL} transform="rotate(-12 86 181)" />
      <ellipse cx="198" cy="181" rx="13" ry="8" fill={CORAL} transform="rotate(12 198 181)" />
      <path
        d="M92,165 Q105,179 118,165"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M166,165 Q179,179 192,165"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M131,191 Q142,200 153,191"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
    </>
  );
}

function JoyFace() {
  return (
    <>
      <ellipse cx="82" cy="181" rx="14" ry="8.5" fill={CORAL} transform="rotate(-12 82 181)" />
      <ellipse cx="202" cy="181" rx="14" ry="8.5" fill={CORAL} transform="rotate(12 202 181)" />
      <path
        d="M92,163 Q105,146 118,163"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M166,163 Q179,146 192,163"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M102,178 C118,189 166,189 182,178 C180,205 164,224 142,225 C120,224 104,205 102,178 Z"
        fill={INK}
        stroke={INK}
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path
        d="M110,185 C128,194 156,194 174,185 L171,194 C156,200 128,200 113,194 Z"
        fill={CREAM}
      />
      <path
        d="M126,208 Q142,198 160,209 Q154,222 142,223 Q130,222 126,208 Z"
        fill={CORAL}
      />
    </>
  );
}

function Feet({ transform = '' }: { transform?: string }) {
  return (
    <g transform={transform}>
      <g fill={GOLD} stroke={INK} strokeWidth="6" strokeLinejoin="round">
        <path d="M94,218 C84,230 78,246 86,256 C94,266 114,268 124,258 C131,250 128,236 122,222 Z" />
        <path d="M160,222 C154,236 151,250 158,258 C168,268 188,266 196,256 C204,246 198,230 188,218 Z" />
      </g>
      <path
        d="M92,250 C98,258 110,260 118,254"
        fill="none"
        stroke={GOLD_SHADE}
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M166,254 C174,260 186,258 192,250"
        fill="none"
        stroke={GOLD_SHADE}
        strokeWidth="4"
        strokeLinecap="round"
      />
    </g>
  );
}

function Arm({ d }: { d: string }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} stroke={INK} strokeWidth="19" />
      <path d={d} stroke={GOLD} strokeWidth="10" />
    </g>
  );
}

function Nub({ x, y, r = 13 }: { x: number; y: number; r?: number }) {
  return <circle cx={x} cy={y} r={r} fill={GOLD} stroke={INK} strokeWidth="5" />;
}

function Sparkle({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  return (
    <path
      d={`M ${cx},${cy - r} C ${cx + r * 0.16},${cy - r * 0.22} ${cx + r * 0.22},${cy - r * 0.16} ${cx + r},${cy} C ${cx + r * 0.22},${cy + r * 0.16} ${cx + r * 0.16},${cy + r * 0.22} ${cx},${cy + r} C ${cx - r * 0.16},${cy + r * 0.22} ${cx - r * 0.22},${cy + r * 0.16} ${cx - r},${cy} C ${cx - r * 0.22},${cy - r * 0.16} ${cx - r * 0.16},${cy - r * 0.22} ${cx},${cy - r} Z`}
      fill={fill}
      stroke={INK}
      strokeWidth="3.2"
      strokeLinejoin="round"
    />
  );
}

function Drop({ x, y, s = 1, rot = 0 }: { x: number; y: number; s?: number; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path
        d="M 0,-15 C 6,-5 10,1 10,6 C 10,12 5,16 0,16 C -5,16 -10,12 -10,6 C -10,1 -6,-5 0,-15 Z"
        fill={MINT}
        stroke={INK}
        strokeWidth="3.8"
        strokeLinejoin="round"
      />
      <path
        d="M -3.5,4 Q -4.5,8 -2,10"
        stroke={CREAM}
        strokeWidth="2.6"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  );
}

function Zed({ x, y, s = 1, rot = 0 }: { x: number; y: number; s?: number; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path
        d="M0,0 H 22 L 2,20 H 24"
        fill="none"
        stroke={INK}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M0,0 H 22 L 2,20 H 24"
        fill="none"
        stroke={CREAM}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function Tail({ d }: { d: string }) {
  return <path d={d} fill={SCARF} stroke={INK} strokeWidth="5.5" strokeLinejoin="round" />;
}

function Knot({ x, y, tails }: { x: number; y: number; tails?: ReactNode }) {
  return (
    <>
      {tails}
      <g transform={`translate(${x - 224} ${y - 220})`}>
        <path
          d="M 215,208 C 223,203 234,204 239,211 C 243,218 241,228 234,233 C 226,237 216,233 212,225 C 209,218 211,212 215,208 Z"
          fill={SCARF}
          stroke={INK}
          strokeWidth="5.5"
          strokeLinejoin="round"
        />
        <path
          d="M 219,216 C 225,218 230,221 235,225"
          stroke={SCARF_SHADE}
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M 220,223 C 224,225 228,227 231,230"
          stroke={SCARF_SHADE}
          strokeWidth="3.2"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M 218,211 Q 223,208 229,209"
          stroke={CREAM}
          strokeWidth="2.8"
          strokeLinecap="round"
          fill="none"
        />
      </g>
    </>
  );
}

interface ReceiptProps {
  clipId: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rot?: number;
  rx?: number;
  ry?: number;
  rows?: number;
  gap?: number;
  total?: boolean;
}

function Receipt({
  clipId,
  x = 0,
  y = 0,
  w = 56,
  h = 86,
  rot = 0,
  rx = 0,
  ry = 0,
  rows = 3,
  gap = 13,
  total = true,
}: ReceiptProps) {
  const teeth = 6;
  let d = `M 1.5,6 Q ${(w * 0.28).toFixed(1)},1.5 ${(w * 0.55).toFixed(1)},4.5 T ${(w - 1.5).toFixed(1)},3.5 L ${(w - 1.5).toFixed(1)},${h - 10} `;
  for (let i = teeth; i > 0; i--) {
    const xr = (w - 1.5) * (i / teeth);
    const xl = (w - 1.5) * ((i - 1) / teeth);
    d += `L ${((xr + xl) / 2).toFixed(1)},${h} L ${xl.toFixed(1)},${h - 10} `;
  }
  d += 'Z';

  const lines: ReactNode[] = [];
  for (let i = 0; i < rows; i++) {
    const yy = 24 + i * gap;
    if (yy > h - 32) break;
    lines.push(
      <g key={i}>
        <path
          d={`M12,${yy} h ${(w * 0.32).toFixed(1)}`}
          stroke={INK}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <path
          d={`M ${(w - 26).toFixed(1)},${yy} h 14`}
          stroke={INK}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      </g>,
    );
  }
  if (total) {
    const yy = Math.min(24 + rows * gap, h - 24);
    lines.push(
      <g key="total">
        <path
          d={`M12,${yy - 6} h ${w - 24}`}
          stroke={INK}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray="1 8"
        />
        <path
          d={`M12,${yy + 4} h ${(w * 0.3).toFixed(1)}`}
          stroke={INK}
          strokeWidth="4.4"
          strokeLinecap="round"
        />
        <path
          d={`M ${(w - 28).toFixed(1)},${yy + 4} h 16`}
          stroke={INK}
          strokeWidth="4.4"
          strokeLinecap="round"
        />
      </g>,
    );
  }

  return (
    <g transform={`rotate(${rot} ${rx} ${ry}) translate(${x} ${y})`}>
      <defs>
        <clipPath id={clipId}>
          <path d={d} />
        </clipPath>
      </defs>
      <path d={d} fill={CREAM} />
      <g clipPath={`url(#${clipId})`}>
        <path
          d={`M${w - 16},0 L${w + 4},0 L${w + 4},${h} L${w - 24},${h} Z`}
          fill={PAPER_SHADE}
        />
      </g>
      {lines}
      <path d={d} fill="none" stroke={INK} strokeWidth="4.2" strokeLinejoin="round" />
    </g>
  );
}

function Bit({
  x,
  y,
  w = 22,
  h = 26,
  rot = 0,
  fill = CREAM,
  lines = 1,
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  rot?: number;
  fill?: string;
  lines?: number;
}) {
  const d = `M 0,4 L 5,0 L 10,4 L 15,0 L ${w},4 L ${w - 1},${h - 5} L ${w - 5},${h} L ${w - 9},${h - 5} L ${w - 14},${h} L 4,${h - 4} L 0,${h - 8} Z`;
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <path d={d} fill={fill} stroke={INK} strokeWidth="3.6" strokeLinejoin="round" />
      {lines > 0 && (
        <>
          <path
            d={`M ${w * 0.25},${h * 0.36} h ${w * 0.5}`}
            stroke={INK}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d={`M ${w * 0.25},${h * 0.6} h ${w * 0.3}`}
            stroke={INK}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </>
      )}
    </g>
  );
}

function WavePose({ uid }: { uid: string }) {
  return (
    <>
      <Feet transform="translate(0,-4)" />
      <Arm d="M 74,178 Q 46,158 36,106" />
      <Arm d="M 212,174 Q 240,168 254,142" />
      <CoinCore uid={`${uid}-w`} face={<GrinFace />} transform="translate(0,-4)" />
      <Knot
        x={224}
        y={218}
        tails={
          <>
            <Tail d="M 234,212 C 248,200 262,196 274,186 C 272,204 258,220 238,226 Z" />
            <Tail d="M 236,228 C 250,230 262,236 274,242 C 260,250 244,244 230,236 Z" />
          </>
        }
      />
      <Receipt clipId={`${uid}-rcw`} x={6} y={14} w={56} h={86} rot={16} rx={34} ry={100} rows={3} />
      <circle cx="34" cy="100" r="11" fill={GOLD} stroke={INK} strokeWidth="4.5" />
      <Sparkle cx={206} cy={62} r={13} fill={GOLD} />
      <Sparkle cx={240} cy={104} r={8} fill={MINT} />
      <Sparkle cx={20} cy={152} r={8} fill={CORAL} />
      <circle cx="228" cy="74" r="4.5" fill={CORAL} />
      <circle cx="66" cy="26" r="4" fill={MINT} />
      <g fill="none" stroke={CREAM} strokeWidth="5" strokeLinecap="round">
        <path d="M 14,16 Q 2,30 10,48" />
        <path d="M 22,6 L 16,2" />
        <path d="M 260,160 Q 270,166 270,178" />
        <path d="M 244,186 L 252,190" />
      </g>
    </>
  );
}

function WorriedPose({ uid }: { uid: string }) {
  return (
    <>
      <Feet transform="translate(0,10)" />
      <CoinCore
        uid={`${uid}-wr`}
        face={<WorriedFace />}
        transform="translate(0,10) translate(140 141) scale(1.03 0.93) translate(-140 -141) rotate(-1.5 140 141)"
      />
      <Knot
        x={228}
        y={230}
        tails={
          <>
            <Tail d="M 228,238 C 236,252 238,266 234,282 C 224,270 220,254 222,240 Z" />
            <Tail d="M 218,242 C 214,256 212,268 216,282 C 226,270 230,256 230,244 Z" />
          </>
        }
      />
      <Arm d="M 66,176 Q 64,204 102,230" />
      <Arm d="M 214,176 Q 216,204 178,230" />
      <Receipt clipId={`${uid}-rcwr`} x={100} y={222} w={80} h={128} rows={6} gap={12} rot={1.5} rx={140} ry={224} />
      <Nub x={102} y={230} r={15} />
      <Nub x={178} y={230} r={15} />
      <Drop x={60} y={62} s={1.15} rot={-24} />
      <Drop x={236} y={74} s={0.95} rot={22} />
      <Drop x={254} y={148} s={0.8} rot={30} />
      <Drop x={194} y={126} s={0.68} rot={8} />
      <g fill="none" stroke={CREAM} strokeWidth="4.5" strokeLinecap="round">
        <path d="M 40,42 Q 30,48 28,60" />
        <path d="M 254,46 Q 264,52 266,64" />
        <path d="M 20,126 q -8,10 0,20" />
        <path d="M 26,158 q -8,10 0,20" />
        <path d="M 260,110 q 8,10 0,20" />
        <path d="M 254,196 q 8,8 2,16" />
      </g>
    </>
  );
}

function AsleepPose({ uid }: { uid: string }) {
  return (
    <>
      <Receipt clipId={`${uid}-rcas`} x={30} y={244} w={220} h={82} rows={2} rot={-1.5} rx={140} ry={280} />
      <Feet transform="translate(0,26)" />
      <CoinCore
        uid={`${uid}-as`}
        face={<AsleepFace />}
        transform="translate(0,38) translate(140 141) scale(1.08 0.84) translate(-140 -141) rotate(-2 140 141)"
      />
      <Arm d="M 60,186 Q 40,206 46,236" />
      <Arm d="M 220,186 Q 246,206 242,238" />
      <Knot
        x={228}
        y={230}
        tails={
          <>
            <Tail d="M 230,236 C 242,244 256,250 268,254 C 254,262 238,256 222,246 Z" />
            <Tail d="M 226,246 C 238,256 250,264 262,270 C 248,274 232,266 218,252 Z" />
          </>
        }
      />
      <Zed x={212} y={96} s={0.85} rot={-6} />
      <Zed x={234} y={64} s={1.05} rot={-4} />
      <Zed x={248} y={28} s={1.25} />
    </>
  );
}

function CelebratePose({ uid }: { uid: string }) {
  return (
    <>
      <Arm d="M 76,172 Q 42,140 36,102" />
      <Arm d="M 208,172 Q 242,140 248,102" />
      <Feet transform="translate(0,-8)" />
      <CoinCore
        uid={`${uid}-cel`}
        face={<JoyFace />}
        transform="translate(0,-18) translate(140 141) scale(0.97 1.05) translate(-140 -141)"
      />
      <Knot
        x={224}
        y={212}
        tails={
          <>
            <Tail d="M 234,208 C 248,196 262,190 274,180 C 272,196 260,210 240,218 Z" />
            <Tail d="M 236,222 C 250,222 264,214 274,204 C 272,220 258,232 240,232 Z" />
          </>
        }
      />
      <Bit x={8} y={34} w={22} h={26} rot={-18} />
      <Bit x={30} y={6} w={20} h={22} rot={12} fill={CORAL} lines={0} />
      <Bit x={240} y={16} w={24} h={28} rot={20} />
      <Bit x={250} y={138} w={20} h={24} rot={-14} fill={MINT} lines={0} />
      <Bit x={4} y={120} w={24} h={28} rot={14} fill={GOLD} lines={0} />
      <Bit x={22} y={186} w={18} h={22} rot={-20} fill={CORAL} lines={0} />
      <Bit x={242} y={170} w={22} h={26} rot={8} />
      <Bit x={142} y={2} w={20} h={20} rot={26} fill={GOLD} lines={0} />
      <Sparkle cx={74} cy={30} r={11} fill={CREAM} />
      <Sparkle cx={20} cy={80} r={8} fill={MINT} />
      <Sparkle cx={262} cy={220} r={8} fill={GOLD} />
      <circle cx="222" cy="4" r="4.5" fill={MINT} />
      <circle cx="66" cy="152" r="4" fill={CORAL} />
      <circle cx="246" cy="120" r="4" fill={CREAM} />
      <g fill="none" stroke={CREAM} strokeWidth="5" strokeLinecap="round">
        <path d="M 78,286 Q 96,276 114,286" />
        <path d="M 92,300 Q 110,290 128,300" />
        <path d="M 152,286 Q 170,276 188,286" />
        <path d="M 168,300 Q 186,290 204,300" />
      </g>
    </>
  );
}

/**
 * Settled's coin mascot. wave = happy / sign-in, worried = you owe,
 * asleep = empty list, celebrating = all settled.
 */
export function CoinMascot({ mood, className }: { mood: CoinMood; className?: string }) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      className={`coin-mascot coin-mascot-${mood}${className ? ` ${className}` : ''}`}
      viewBox="0 0 280 356"
      aria-hidden="true"
      focusable="false"
    >
      {mood === 'wave' && <WavePose uid={uid} />}
      {mood === 'worried' && <WorriedPose uid={uid} />}
      {mood === 'asleep' && <AsleepPose uid={uid} />}
      {mood === 'celebrating' && <CelebratePose uid={uid} />}
    </svg>
  );
}

/** Coin mascot head alone: the logo and favicon mark. */
export function MascotHead({ className, outline = 8.5 }: { className?: string; outline?: number }) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      className={`mascot-head${className ? ` ${className}` : ''}`}
      viewBox="34 52 216 218"
      aria-hidden="true"
      focusable="false"
    >
      <CoinCore
        uid={`${uid}-head`}
        face={<GrinFace />}
        transform="translate(0,8)"
        outline={outline}
        heavy={outline * 1.3}
        tickW={3.2}
      />
      <Knot x={224} y={226} />
    </svg>
  );
}
