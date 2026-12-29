import "./Scooter.css";

/** The five-petal flower from the paint on our scooters. */
export function Flower({ size, fill, heart, ...svg }: { size: number; fill: string; heart: string } & React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} {...svg}>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cy="-6.2" rx="4.4" ry="5.6" fill={fill} transform={`rotate(${a})`} />)}
      <circle r="2.6" fill={heart} />
    </svg>
  );
}

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 235)`}>
      <g className="scooter-wheel">
        <circle r="42" fill="#1B2326" />
        <circle r="27" fill="#2E393D" stroke="#C9D3D5" strokeWidth="3" />
        {[0, 60, 120, 180, 240, 300].map((a) => <path key={a} d="M0 -6V-25" stroke="#C9D3D5" strokeWidth="5" strokeLinecap="round" transform={`rotate(${a})`} />)}
        <circle r="8" fill="#C9D3D5" />
      </g>
    </g>
  );
}

/** Our scooter from the side: white, with the pink band and its flowers. */
export function Scooter() {
  const small = (x: number, y: number, s = 0.62) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`}>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cy="-6.2" rx="4.4" ry="5.6" fill="#fff" transform={`rotate(${a})`} />)}
      <circle r="2.4" fill="#E6186D" />
    </g>
  );
  return (
    <svg viewBox="0 0 400 282" className="block w-full overflow-visible" aria-hidden>
      <ellipse cx="206" cy="278" rx="172" ry="6" fill="#052B23" opacity=".55" />
      <Wheel x={92} />
      <Wheel x={318} />
      <g className="scooter-body">
        {/* fork and mirror */}
        <path d="M284 128L318 235" stroke="#7D8A8E" strokeWidth="9" strokeLinecap="round" />
        <path d="M262 74L246 36" stroke="#1B2326" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="243" cy="27" rx="19" ry="13" fill="#1B2326" transform="rotate(-14 243 27)" />
        {/* under the seat, motor cover, floor */}
        <path d="M96 164L206 160L214 214L128 226Z" fill="#1B2326" />
        <path d="M84 222Q112 206 156 212L186 226Q150 246 92 244Q74 234 84 222Z" fill="#2E393D" />
        <path d="M176 202H282L276 226H196Q180 222 176 202Z" fill="#fff" />
        <path d="M184 203H270" stroke="#1B2326" strokeWidth="7" strokeLinecap="round" />
        {/* tail */}
        <path d="M38 140Q80 146 206 154Q196 190 172 206Q120 176 62 170Q42 160 38 140Z" fill="#fff" />
        <path d="M42 146Q96 150 180 157Q184 178 172 200Q124 168 60 162Q46 156 42 146Z" fill="#E6186D" />
        {small(78, 156, 0.5)}{small(102, 160)}{small(130, 167, 0.72)}{small(154, 176, 0.55)}{small(156, 162, 0.42)}
        <path d="M30 142Q40 138 46 146L54 164Q38 162 30 142Z" fill="#FF5B4D" />
        {/* seat and rail */}
        <path d="M58 134Q54 114 92 112Q138 108 156 122Q184 122 212 140Q218 152 204 157Q120 152 66 146Q58 144 58 134Z" fill="#1B2326" />
        <path d="M74 120L38 114Q26 116 32 128L48 144" stroke="#C9D3D5" strokeWidth="6" fill="none" strokeLinecap="round" />
        {/* front shield */}
        <path d="M252 96L290 88Q330 132 336 186L308 206L276 222L268 206Q280 156 252 96Z" fill="#fff" />
        <path d="M268 104L290 100Q318 136 325 180L304 194Q298 142 268 104Z" fill="#E6186D" />
        {small(287, 113, 0.5)}{small(299, 134, 0.66)}{small(308, 157, 0.74)}{small(314, 179, 0.5)}
        <path d="M318 134Q336 138 341 160Q332 164 326 160Z" fill="#FFF3C4" />
        {/* front fender */}
        <path d="M276 212Q288 180 330 184Q366 190 372 226Q348 204 318 206Q296 206 286 226Z" fill="#fff" />
        {/* head, light and handle */}
        <path d="M240 86Q256 58 288 66Q306 74 312 92Q282 106 246 100Z" fill="#fff" />
        <path d="M288 72Q304 78 310 90Q300 96 288 94Z" fill="#FFF3C4" />
        <path d="M256 84L224 78" stroke="#1B2326" strokeWidth="11" strokeLinecap="round" />
      </g>
    </svg>
  );
}
