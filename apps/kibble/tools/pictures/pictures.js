// Source drawings for the big Nonograms pictures. Each is SVG in a 100×100
// box (black = filled). tools/build-nonograms.mjs pixelates them to the grid
// size, then nudges the fewest cells needed for exactly one solution that a
// player can reach without guessing.
module.exports = [
  // ---- 20×20 ----
  { id: 'x-dog', name: 'Schnauzer', size: 20, svg: `
    <path d="M18 8 L34 22 L66 22 L82 8 L84 38 L76 50 L24 50 L16 38 Z"/>
    <path d="M24 46 Q50 40 76 46 L74 70 Q62 92 50 92 Q38 92 26 70 Z"/>
    <circle cx="38" cy="38" r="5" fill="#fff"/><circle cx="62" cy="38" r="5" fill="#fff"/>
    <ellipse cx="50" cy="58" rx="9" ry="6" fill="#fff"/>
    <path d="M30 66 Q50 80 70 66 L66 84 Q50 96 34 84 Z" fill="#fff"/>
    <path d="M36 72 L64 72 L60 80 L40 80 Z"/>` },
  { id: 'x-teacup', name: 'Teacup', size: 20, svg: `
    <path d="M40 6 Q46 14 40 22 M52 4 Q58 12 52 20" stroke="#000" stroke-width="5" fill="none"/>
    <path d="M12 30 L76 30 L70 68 Q66 78 44 78 Q22 78 18 68 Z"/>
    <path d="M74 36 Q96 36 92 52 Q88 64 70 62 L72 54 Q84 54 84 48 Q84 42 74 44 Z"/>
    <ellipse cx="46" cy="86" rx="40" ry="7"/>
    <path d="M28 42 L60 42 L58 52 L30 52 Z" fill="#fff"/>` },
  { id: 'x-butterfly', name: 'Butterfly', size: 20, svg: `
    <path d="M50 30 Q30 2 10 14 Q0 34 22 48 Q4 62 16 82 Q34 92 50 66 Q66 92 84 82 Q96 62 78 48 Q100 34 90 14 Q70 2 50 30 Z"/>
    <circle cx="28" cy="28" r="7" fill="#fff"/><circle cx="72" cy="28" r="7" fill="#fff"/>
    <circle cx="30" cy="70" r="5" fill="#fff"/><circle cx="70" cy="70" r="5" fill="#fff"/>
    <rect x="46" y="22" width="8" height="58" rx="4" fill="#fff"/>
    <path d="M44 22 L36 6 M56 22 L64 6" stroke="#000" stroke-width="4"/>` },
  { id: 'x-anchor', name: 'Anchor', size: 20, svg: `
    <circle cx="50" cy="14" r="9" fill="none" stroke="#000" stroke-width="7"/>
    <rect x="45" y="22" width="10" height="66"/>
    <rect x="26" y="34" width="48" height="9" rx="4"/>
    <path d="M10 56 Q14 92 50 94 Q86 92 90 56 L80 62 Q76 82 50 84 Q24 82 20 62 Z"/>
    <path d="M4 60 L18 48 L24 66 Z M96 60 L82 48 L76 66 Z"/>` },
  { id: 'x-crown', name: 'Crown', size: 20, svg: `
    <path d="M8 30 L28 54 L50 18 L72 54 L92 30 L84 78 L16 78 Z"/>
    <rect x="14" y="82" width="72" height="10" rx="3"/>
    <circle cx="8" cy="26" r="6"/><circle cx="50" cy="12" r="6"/><circle cx="92" cy="26" r="6"/>
    <circle cx="32" cy="66" r="5" fill="#fff"/><circle cx="50" cy="62" r="6" fill="#fff"/><circle cx="68" cy="66" r="5" fill="#fff"/>` },
  { id: 'x-snail', name: 'Snail', size: 20, svg: `
    <circle cx="56" cy="48" r="32"/>
    <path d="M56 48 m-4 0 a4 4 0 1 1 8 0 a10 10 0 1 1 -20 0 a16 16 0 1 1 32 0 a22 22 0 1 1 -44 0" stroke="#fff" stroke-width="5" fill="none"/>
    <path d="M4 88 Q8 72 22 70 L30 70 Q34 80 56 82 L96 82 Q98 92 88 92 L8 92 Z"/>
    <path d="M10 76 L4 50 M18 72 L16 46" stroke="#000" stroke-width="4"/>
    <circle cx="4" cy="48" r="4"/><circle cx="16" cy="44" r="4"/>` },
  { id: 'x-penguin', name: 'Penguin', size: 20, svg: `
    <ellipse cx="50" cy="56" rx="30" ry="40"/>
    <ellipse cx="50" cy="64" rx="16" ry="24" fill="#fff"/>
    <circle cx="42" cy="30" r="4" fill="#fff"/><circle cx="58" cy="30" r="4" fill="#fff"/>
    <path d="M44 38 L56 38 L50 46 Z" fill="#fff"/>
    <path d="M20 48 L6 76 L22 70 Z M80 48 L94 76 L78 70 Z"/>
    <path d="M30 92 L46 92 L40 98 L24 98 Z M54 92 L70 92 L76 98 L60 98 Z"/>` },
  { id: 'x-cat', name: 'Sitting cat', size: 20, svg: `
    <path d="M30 6 L40 20 L60 20 L70 6 L72 34 Q72 46 60 50 L40 50 Q28 46 28 34 Z"/>
    <path d="M36 48 L64 48 Q84 62 82 88 L18 88 Q16 62 36 48 Z"/>
    <path d="M78 84 Q98 82 94 62 Q92 54 86 58 Q90 70 78 74 Z"/>
    <circle cx="42" cy="32" r="4" fill="#fff"/><circle cx="58" cy="32" r="4" fill="#fff"/>
    <rect x="16" y="88" width="68" height="8" rx="3"/>
    <path d="M50 60 L50 88" stroke="#fff" stroke-width="4"/>` },
  { id: 'x-key', name: 'Old key', size: 20, svg: `
    <circle cx="26" cy="30" r="20"/><circle cx="26" cy="30" r="9" fill="#fff"/>
    <path d="M40 42 L84 86 L76 94 L32 50 Z"/>
    <path d="M62 64 L72 54 L78 60 L68 70 Z M72 74 L82 64 L88 70 L78 80 Z"/>` },
  { id: 'x-guitar', name: 'Guitar', size: 20, svg: `
    <circle cx="36" cy="72" r="22"/><circle cx="50" cy="52" r="16"/>
    <circle cx="40" cy="66" r="7" fill="#fff"/>
    <path d="M50 46 L84 12 L90 18 L56 52 Z"/>
    <path d="M80 6 L96 22 L90 28 L74 12 Z"/>
    <path d="M22 84 L34 72" stroke="#fff" stroke-width="4"/>` },
  // ---- 25×25 ----
  { id: 'x-elephant', name: 'Elephant', size: 25, svg: `
    <ellipse cx="52" cy="50" rx="34" ry="24"/>
    <circle cx="24" cy="40" r="18"/>
    <path d="M10 44 Q2 64 8 84 L16 84 Q12 66 20 52 Z"/>
    <path d="M30 26 Q52 18 50 44 Q46 58 30 54 Z" fill="#fff"/>
    <path d="M32 30 Q48 26 46 44 Q42 54 32 50 Z"/>
    <rect x="28" y="64" width="12" height="26" rx="3"/><rect x="44" y="66" width="12" height="24" rx="3"/>
    <rect x="62" y="66" width="12" height="24" rx="3"/><rect x="76" y="62" width="10" height="28" rx="3"/>
    <path d="M86 46 Q96 52 94 66" stroke="#000" stroke-width="3" fill="none"/>
    <circle cx="18" cy="36" r="3" fill="#fff"/>
    <rect x="4" y="92" width="92" height="4"/>` },
  { id: 'x-castle', name: 'Castle', size: 25, svg: `
    <path d="M6 30 h8 v-8 h6 v8 h6 v-8 h6 v8 h6 V96 H6 Z"/>
    <path d="M62 30 h8 v-8 h6 v8 h6 v-8 h6 v8 h6 V96 H62 Z"/>
    <path d="M36 44 h6 v-8 h6 v8 h4 v-8 h6 v8 h6 V96 H36 Z"/>
    <path d="M42 96 V76 Q50 64 58 76 V96 Z" fill="#fff"/>
    <rect x="18" y="44" width="6" height="12" fill="#fff"/><rect x="76" y="44" width="6" height="12" fill="#fff"/>
    <rect x="47" y="50" width="6" height="10" fill="#fff"/>
    <path d="M50 36 V10 L66 16 L50 22" fill="#000"/>` },
  { id: 'x-tortoise', name: 'Tortoise', size: 25, svg: `
    <path d="M14 70 Q16 26 52 24 Q88 26 90 70 Z"/>
    <path d="M38 34 L52 30 L66 34 L70 50 L60 62 L44 62 L34 50 Z" fill="#fff"/>
    <path d="M42 38 L52 35 L62 38 L65 50 L57 58 L47 58 L39 50 Z"/>
    <path d="M22 56 L34 50 M82 56 L70 50 M30 68 L44 62 M74 68 L60 62" stroke="#fff" stroke-width="3"/>
    <rect x="8" y="68" width="88" height="8" rx="4"/>
    <path d="M90 60 Q100 50 98 64 Q96 74 88 72 Z"/>
    <rect x="20" y="74" width="12" height="14" rx="3"/><rect x="70" y="74" width="12" height="14" rx="3"/>
    <path d="M10 70 L2 76 L10 76 Z"/>
    <circle cx="94" cy="60" r="2" fill="#fff"/>` },
  { id: 'x-ship', name: 'Sailing ship', size: 25, svg: `
    <path d="M6 66 L94 66 L82 84 L16 84 Z"/>
    <rect x="47" y="8" width="5" height="58"/>
    <path d="M20 16 Q34 30 20 46 L44 46 Q50 30 44 16 Z"/>
    <path d="M56 12 Q72 28 56 44 L82 44 Q90 28 82 12 Z"/>
    <path d="M18 50 L46 50 L46 62 L12 62 Z M54 48 L86 48 L90 62 L54 62 Z"/>
    <path d="M52 4 L66 8 L52 12 Z"/>
    <circle cx="30" cy="74" r="3" fill="#fff"/><circle cx="50" cy="74" r="3" fill="#fff"/><circle cx="70" cy="74" r="3" fill="#fff"/>
    <path d="M2 92 Q14 86 26 92 T50 92 T74 92 T98 92" stroke="#000" stroke-width="4" fill="none"/>` },
  // ---- 30×30 ----
  { id: 'x-balloon', name: 'Hot air balloon', size: 30, svg: `
    <path d="M50 4 C10 4 8 40 24 58 L38 72 L62 72 L76 58 C92 40 90 4 50 4 Z"/>
    <path d="M50 6 C36 14 34 44 42 70 L46 70 C40 44 42 16 50 6 Z M50 6 C64 14 66 44 58 70 L54 70 C60 44 58 16 50 6 Z" fill="#fff"/>
    <path d="M18 30 Q50 40 82 30 L80 36 Q50 46 20 36 Z" fill="#fff"/>
    <path d="M38 72 L40 82 M62 72 L60 82" stroke="#000" stroke-width="3"/>
    <rect x="38" y="82" width="24" height="14" rx="2"/>
    <rect x="42" y="86" width="16" height="3" fill="#fff"/>
    <circle cx="10" cy="76" r="5"/><circle cx="16" cy="72" r="6"/><circle cx="22" cy="76" r="5"/>
    <circle cx="82" cy="84" r="4"/><circle cx="88" cy="80" r="5"/><circle cx="93" cy="84" r="4"/>` },
  { id: 'x-rabbit', name: 'Rabbit', size: 30, svg: `
    <path d="M28 2 Q18 4 22 30 L28 46 L40 42 Q42 8 28 2 Z"/>
    <path d="M54 2 Q42 4 42 30 L44 44 L56 44 Q64 10 54 2 Z"/>
    <circle cx="40" cy="52" r="16"/>
    <ellipse cx="60" cy="76" rx="30" ry="20"/>
    <circle cx="88" cy="70" r="7"/>
    <circle cx="34" cy="50" r="3" fill="#fff"/>
    <path d="M22 58 L10 56 M22 62 L10 64" stroke="#000" stroke-width="2"/>
    <ellipse cx="32" cy="92" rx="12" ry="5"/><ellipse cx="74" cy="94" rx="14" ry="4"/>` },
  { id: 'x-lighthouse', name: 'Lighthouse', size: 30, svg: `
    <path d="M40 30 L60 30 L67 86 L33 86 Z"/>
    <path d="M38 44 L62 44 L63 52 L37 52 Z M36 62 L64 62 L65 70 L35 70 Z" fill="#fff"/>
    <rect x="38" y="16" width="24" height="14"/>
    <rect x="43" y="19" width="14" height="8" fill="#fff"/>
    <path d="M34 16 L50 4 L66 16 Z"/>
    <path d="M62 19 L96 10 M62 24 L96 30 M38 19 L4 10 M38 24 L4 30" stroke="#000" stroke-width="3"/>
    <path d="M45 86 V76 Q50 70 55 76 V86 Z" fill="#fff"/>
    <path d="M16 86 L84 86 L90 94 L10 94 Z"/>
    <path d="M0 98 Q12 94 24 98 T48 98 T72 98 T100 98" stroke="#000" stroke-width="4" fill="none"/>` },
  { id: 'x-bicycle', name: 'Bicycle', size: 30, svg: `
    <circle cx="22" cy="66" r="18" fill="none" stroke="#000" stroke-width="6"/>
    <circle cx="78" cy="66" r="18" fill="none" stroke="#000" stroke-width="6"/>
    <circle cx="22" cy="66" r="4"/><circle cx="78" cy="66" r="4"/>
    <path d="M22 66 L40 38 L70 38 L50 66 Z M40 38 L50 66 M70 38 L78 66 M66 26 L72 38" stroke="#000" stroke-width="5" fill="none" stroke-linejoin="round"/>
    <path d="M32 32 L48 32" stroke="#000" stroke-width="6" stroke-linecap="round"/>
    <path d="M60 24 L74 24" stroke="#000" stroke-width="5" stroke-linecap="round"/>
    <circle cx="50" cy="66" r="6"/>` },
];
