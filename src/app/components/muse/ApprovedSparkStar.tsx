import React, {useId} from "react";

/** Exact approved Muse star artwork and pack geometry. Only JSX/ID adaptation. */
export function ApprovedSparkStar(){
 const prefix="spark-star"+useId().replace(/[^a-zA-Z0-9_-]/g,"");
 return (
<svg viewBox="0 0 120 120">
              <defs>
                <linearGradient id={`${prefix}-ssBody`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#ffb3ec"/><stop offset=".32" stopColor="#f052c8"/>
                  <stop offset=".68" stopColor="#a855f7"/><stop offset="1" stopColor="#6d28d9"/>
                </linearGradient>
                <radialGradient id={`${prefix}-ssHalo`} cx=".5" cy=".5" r=".5">
                  <stop offset="0" stopColor="#e879f9" stopOpacity=".55"/>
                  <stop offset=".6" stopColor="#a855f7" stopOpacity=".22"/>
                  <stop offset="1" stopColor="#a855f7" stopOpacity="0"/>
                </radialGradient>
                <radialGradient id={`${prefix}-ssCheek`} cx=".5" cy=".5" r=".5">
                  <stop offset="0" stopColor="#ff8fd8" stopOpacity=".85"/>
                  <stop offset="1" stopColor="#ff8fd8" stopOpacity="0"/>
                </radialGradient>
                <linearGradient id={`${prefix}-ssIg`} x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0" stopColor="#feda75"/><stop offset=".35" stopColor="#fa7e1e"/>
                  <stop offset=".62" stopColor="#d62976"/><stop offset=".85" stopColor="#962fbf"/>
                  <stop offset="1" stopColor="#4f5bd5"/>
                </linearGradient>
                <path id={`${prefix}-ssMini`} d="M0-7 C1.2-2.4 2.4-1.2 7 0 C2.4 1.2 1.2 2.4 0 7 C-1.2 2.4-2.4 1.2-7 0 C-2.4-1.2-1.2-2.4 0-7 Z"/>
              </defs>
              <circle className="halo" cx="60" cy="58" r="56" fill={`url(#${prefix}-ssHalo)`}/>
              <g className="orbit">
                <use href={`#${prefix}-ssMini`} transform="translate(114 42) scale(1.15)" fill="#f9a8e8"/>
                <use href={`#${prefix}-ssMini`} transform="translate(7 78) scale(.95)" fill="#c4b5fd"/>
                <use href={`#${prefix}-ssMini`} transform="translate(60 30) scale(.75)" fill="#fff"/>
              </g>
              <g className="body-group">
                <g className="arm-l">
                  <path d="M30 72 q-11 3 -13 12" fill="none" stroke="#a855f7" strokeWidth="6.5" strokeLinecap="round"/>
                  <circle className="hand-l" cx="16.5" cy="85.5" r="5.6" fill="#d8b4fe"/>
                </g>
                <g className="arm-r">
                  <path d="M90 72 q11 3 13 12" fill="none" stroke="#a855f7" strokeWidth="6.5" strokeLinecap="round"/>
                  <g className="wand" aria-hidden="true">
                    <path d="M99 90 L121 52" stroke="#92400e" strokeWidth="5.2" strokeLinecap="round"/>
                    <path d="M99 90 L121 52" stroke="#fcd34d" strokeWidth="2" strokeLinecap="round"/>
                    <circle cx="124" cy="46" r="14" fill="#fde68a" opacity=".38"/>
                    <use href={`#${prefix}-ssMini`} transform="translate(124 46) scale(1.75)" fill="#fcd34d"/>
                    <g className="burst">
                      <use href={`#${prefix}-ssMini`} transform="translate(124 26) scale(.85)" fill="#fff"/>
                      <use href={`#${prefix}-ssMini`} transform="translate(143 40) scale(.75)" fill="#f9a8e8"/>
                      <use href={`#${prefix}-ssMini`} transform="translate(140 62) scale(.68)" fill="#7dd3fc"/>
                      <use href={`#${prefix}-ssMini`} transform="translate(106 34) scale(.65)" fill="#c4b5fd"/>
                      <circle cx="136" cy="28" r="2.6" fill="#fde68a"/>
                      <circle cx="108" cy="62" r="2.3" fill="#5eead4"/>
                    </g>
                  </g>
                  <circle className="hand-r" cx="103.5" cy="85.5" r="5.6" fill="#d8b4fe"/>
                </g>
                <path d="M60 5 C66.5 28 73 39 89 46.5 C99 51 109 54.5 115 58.5
                         C109 62.5 99 66.5 89 71.5 C73 79 66.5 90 60 113
                         C53.5 90 47 79 31 71.5 C21 66.5 11 62.5 5 58.5
                         C11 54.5 21 51 31 46.5 C47 39 53.5 28 60 5 Z" fill={`url(#${prefix}-ssBody)`}/>
                <ellipse cx="47" cy="42" rx="17" ry="11" fill="#fff" opacity=".38" transform="rotate(-28 47 42)"/>
                <ellipse cx="60" cy="66" rx="15" ry="12" fill="#fff" opacity=".14"/>
                <path d="M69 4 a8.5 8.5 0 1 0 6 13.5 A10.5 10.5 0 0 1 69 4 Z" fill="#fcd34d"/>
                <use href={`#${prefix}-ssMini`} transform="translate(78 20) scale(.5)" fill="#fde68a"/>
                <ellipse cx="38" cy="66" rx="8.5" ry="5.5" fill={`url(#${prefix}-ssCheek)`}/>
                <ellipse cx="82" cy="66" rx="8.5" ry="5.5" fill={`url(#${prefix}-ssCheek)`}/>
                <g className="brows" fill="none" stroke="#4c1d95" strokeWidth="2.4" strokeLinecap="round" opacity=".75">
                  <path className="brow-l" d="M42 45 q5-3.4 10 0"/><path className="brow-r" d="M68 45 q5-3.4 10 0"/>
                </g>
                <g className="eyes"><g className="pupils">
                  <ellipse cx="47" cy="56" rx="5.3" ry="7.3" fill="#2a0a45"/>
                  <ellipse cx="73" cy="56" rx="5.3" ry="7.3" fill="#2a0a45"/>
                  <circle cx="48.8" cy="53.2" r="2" fill="#fff"/>
                  <circle cx="74.8" cy="53.2" r="2" fill="#fff"/>
                  <circle cx="45.8" cy="58.6" r=".9" fill="#f9a8e8"/>
                  <circle cx="71.8" cy="58.6" r=".9" fill="#f9a8e8"/>
                </g></g>
                <g className="eyes-happy" fill="none" stroke="#2a0a45" strokeWidth="3" strokeLinecap="round">
                  <path d="M41.5 57 q5.5-6 11 0"/><path d="M67.5 57 q5.5-6 11 0"/>
                </g>
                <path className="mouth-smile" d="M53.5 66 q6.5 5.5 13 0" fill="none" stroke="#2a0a45" strokeWidth="2.8" strokeLinecap="round"/>
                <path className="mouth-open" d="M52.5 64.5 q7.5 9 15 0 q-7.5 3.4 -15 0 Z" fill="#2a0a45"/>
                <path className="mouth-flat" d="M55 68 q5-2.6 10 0" fill="none" stroke="#2a0a45" strokeWidth="2.8" strokeLinecap="round"/>
                <ellipse className="mouth-sing" cx="60" cy="68.5" rx="4.6" ry="5.8" fill="#2a0a45"/>
                <ellipse className="mouth-sing" cx="60" cy="71" rx="2.7" ry="2.2" fill="#f472b6"/>
                <path className="mouth-worry" d="M53 69.5 q3.5-3.2 7 0 q3.5 3.2 7 0" fill="none" stroke="#2a0a45" strokeWidth="2.8" strokeLinecap="round"/>
                <g className="notes" aria-hidden="true" fontFamily="inherit">
                  <text className="note n1" x="86" y="60" fontSize="24" fill="#f9a8e8">&#9834;</text>
                  <text className="note n2" x="101" y="44" fontSize="20" fill="#7dd3fc">&#9835;</text>
                  <text className="note n3" x="73" y="38" fontSize="17" fill="#fde68a">&#9834;</text>
                </g>
                <g className="cap" aria-hidden="true">
                  <path d="M35 37 Q33 7 60 5 Q87 7 85 37 Z" fill="#3730a3"/>
                  <path d="M35 37 Q33 7 60 5 Q87 7 85 37 L76 37 Q77 16 60 14 Q43 16 44 37 Z" fill="#4338ca" opacity=".65"/>
                  <path d="M34.5 31 Q60 38 85.5 31 L85.5 37.5 Q60 44.5 34.5 37.5 Z" fill="#db2777"/>
                  <path d="M29 38.5 Q60 50 93 38.5 Q95.5 47 60 51.5 Q26.5 47 29 38.5 Z" fill="#1e1b4b"/>
                  <use href={`#${prefix}-ssMini`} transform="translate(60 21) scale(1.05)" fill="#fcd34d"/>
                </g>
                <g className="celebrate" aria-hidden="true">
                  <use href={`#${prefix}-ssMini`} transform="translate(24 30) scale(.8)" fill="#f9a8e8"/>
                  <use href={`#${prefix}-ssMini`} transform="translate(97 24) scale(.9)" fill="#fcd34d"/>
                  <use href={`#${prefix}-ssMini`} transform="translate(104 58) scale(.65)" fill="#7dd3fc"/>
                  <use href={`#${prefix}-ssMini`} transform="translate(15 62) scale(.6)" fill="#5eead4"/>
                </g>

                <g className="gen" aria-hidden="true">
                  <g className="gen-frame2">
                    <rect x="0" y="12" width="30" height="21" rx="5" fill="#241243" stroke="#a78bfa" strokeWidth="1.6"/>
                    <g fill="#c4b5fd" opacity=".85">
                      <rect x="3.6" y="15" width="3.6" height="2.6" rx="1"/><rect x="10.2" y="15" width="3.6" height="2.6" rx="1"/>
                      <rect x="16.8" y="15" width="3.6" height="2.6" rx="1"/><rect x="23.4" y="15" width="3.6" height="2.6" rx="1"/>
                      <rect x="3.6" y="27.4" width="3.6" height="2.6" rx="1"/><rect x="10.2" y="27.4" width="3.6" height="2.6" rx="1"/>
                      <rect x="16.8" y="27.4" width="3.6" height="2.6" rx="1"/><rect x="23.4" y="27.4" width="3.6" height="2.6" rx="1"/>
                    </g>
                    <path d="M12.4 18.6 L19.6 22.5 L12.4 26.4 Z" fill="#f9a8e8"/>
                  </g>
                  <g className="gen-frame">
                    <rect x="86" y="2" width="34" height="25" rx="6" fill="#1e0f3d" stroke="#f9a8e8" strokeWidth="1.8"/>
                    <g fill="#f9a8e8" opacity=".9">
                      <rect x="89.6" y="5" width="4" height="2.8" rx="1.1"/><rect x="97.2" y="5" width="4" height="2.8" rx="1.1"/>
                      <rect x="104.8" y="5" width="4" height="2.8" rx="1.1"/><rect x="112.4" y="5" width="4" height="2.8" rx="1.1"/>
                      <rect x="89.6" y="21.2" width="4" height="2.8" rx="1.1"/><rect x="97.2" y="21.2" width="4" height="2.8" rx="1.1"/>
                      <rect x="104.8" y="21.2" width="4" height="2.8" rx="1.1"/><rect x="112.4" y="21.2" width="4" height="2.8" rx="1.1"/>
                    </g>
                    <rect x="90" y="9.6" width="26" height="10.8" rx="3" fill="#3b1470"/>
                    <rect className="gen-scan" x="91" y="9.6" width="2.4" height="10.8" fill="#5eead4"/>
                    <path className="gen-play" d="M99.4 11.2 L107.8 15 L99.4 18.8 Z" fill="#fcd34d"/>
                  </g>
                  <rect className="gen-dot d1" x="91.5" y="32.5" width="6.4" height="4.6" rx="1.7"/>
                  <rect className="gen-dot d2" x="100.5" y="32.5" width="6.4" height="4.6" rx="1.7"/>
                  <rect className="gen-dot d3" x="109.5" y="32.5" width="6.4" height="4.6" rx="1.7"/>
                </g>
                <g className="post" aria-hidden="true">
                  <path className="plane-trail" d="M103 82 Q131 64 123 27" fill="none" stroke="#c4b5fd" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="0.1 6.5"/>
                  <g className="plat plat-yt" style={{'--tx':'89px','--ty':'51px'} as React.CSSProperties}>
                    <rect x="3" y="26.5" width="22" height="15" rx="4.5" fill="#f03"/>
                    <path d="M11.4 30.4 L17.8 34 L11.4 37.6 Z" fill="#fff"/>
                  </g>
                  <g className="plat plat-tt" style={{'--tx':'65px','--ty':'73px'} as React.CSSProperties}>
                    <circle cx="38" cy="12" r="11.5" fill="#101014" stroke="rgba(255,255,255,.35)" strokeWidth="1.2"/>
                    <text x="36.7" y="17.6" textAnchor="middle" fontSize="15" fontWeight="700" fill="#25f4ee" opacity=".85" fontFamily="inherit">&#9834;</text>
                    <text x="39.3" y="17.6" textAnchor="middle" fontSize="15" fontWeight="700" fill="#fe2c55" opacity=".85" fontFamily="inherit">&#9834;</text>
                    <text x="38" y="17.6" textAnchor="middle" fontSize="15" fontWeight="700" fill="#fff" fontFamily="inherit">&#9834;</text>
                  </g>
                  <g className="plat plat-ig" style={{'--tx':'17px','--ty':'71px'} as React.CSSProperties}>
                    <rect x="75" y="3" width="22" height="22" rx="6.5" fill={`url(#${prefix}-ssIg)`}/>
                    <circle cx="86" cy="14" r="5" fill="none" stroke="#fff" strokeWidth="2"/>
                    <circle cx="92.6" cy="7.4" r="1.7" fill="#fff"/>
                  </g>
                  <g className="plat plat-x" style={{'--tx':'-5px','--ty':'35px'} as React.CSSProperties}>
                    <circle cx="108" cy="50" r="11" fill="#0f0f12" stroke="rgba(255,255,255,.4)" strokeWidth="1.2"/>
                    <text x="108" y="55" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" fontFamily="inherit">X</text>
                  </g>
                  <g className="plane">
                    <path d="M104 20 L127 3 L118 26 L113 19 Z" fill="#fff"/>
                    <path d="M113 19 L127 3 L115.5 22.5 Z" fill="#c4b5fd"/>
                  </g>
                </g>
                <g className="warn" aria-hidden="true">
                  <use className="warn-spark" href={`#${prefix}-ssMini`} transform="translate(13 28) scale(.75)" fill="#fbbf24"/>
                  <use className="warn-spark" href={`#${prefix}-ssMini`} transform="translate(19 47) scale(.52)" fill="#fb923c"/>
                  <circle className="warn-ring" cx="101" cy="25" r="15" fill="none" stroke="#fbbf24" strokeWidth="2.4"/>
                  <g className="warn-badge">
                    <path d="M101 9 L116.5 36 Q117.6 39.2 114 39.2 H88 Q84.4 39.2 85.5 36 Z" fill="#f59e0b" stroke="#fde68a" strokeWidth="1.6" strokeLinejoin="round"/>
                    <text x="101" y="35.5" textAnchor="middle" fontSize="17" fontWeight="900" fill="#451a03" fontFamily="inherit">!</text>
                  </g>
                </g>
                <g className="bored-props" aria-hidden="true">
<g className="prop-snack"><path d="M88 78 h26 l-4 18 h-18 Z" fill="#f472b6"/><path d="M92 78 l3 18 M101 78 v18 M110 78 l-3 18" stroke="#fff" strokeWidth="2.4"/><circle cx="93" cy="74" r="6" fill="#fef3c7"/><circle cx="102" cy="70" r="7" fill="#fff7ed"/><circle cx="111" cy="74" r="6" fill="#fef3c7"/></g>
<g className="prop-ball"><circle cx="102" cy="84" r="13" fill="#38bdf8"/><path d="M89 84 h26 M102 71 v26 M93 74 q9 10 18 0 M93 94 q9-10 18 0" fill="none" stroke="#fff" strokeWidth="2.2"/></g>
<g className="prop-movie"><rect x="82" y="58" width="36" height="25" rx="5" fill="#1e0f3d" stroke="#f9a8e8" strokeWidth="2"/><path d="M96 64 L108 70.5 L96 77 Z" fill="#fcd34d"/><path d="M92 88 h16" stroke="#c4b5fd" strokeWidth="3" strokeLinecap="round"/></g>
</g>
<g className="badge-check">
                  <circle cx="97" cy="30" r="10" fill="#059669"/>
                  <path d="M92.5 30.5 l3.2 3.2 5.8-6.4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/>
                </g>
                <g className="badge-q">
                  <circle cx="97" cy="30" r="10" fill="#f59e0b"/>
                  <text x="97" y="35" textAnchor="middle" fontSize="13" fontWeight="800" fill="#451a03" fontFamily="inherit">?</text>
                </g>
              </g>
              <use className="twinkle" href={`#${prefix}-ssMini`} transform="translate(14 26) scale(.75)" fill="#f9a8e8"/>
              <use className="twinkle t2" href={`#${prefix}-ssMini`} transform="translate(107 88) scale(.6)" fill="#c4b5fd"/>
              <use className="twinkle t3" href={`#${prefix}-ssMini`} transform="translate(16 96) scale(.5)" fill="#fff"/>
            </svg>
 );
}
