/**
 * Original miniature travel prints, not photographs or availability badges.
 * Everything actionable, including the market status, stays in MarketsSection.
 */
const scenes = {
  siargao: ['#183650', '#905777', '#ffb968', '#ffe59a', '#072838'],
  bali: ['#10254b', '#337d89', '#faac77', '#fff5be', '#072b34'],
  manila: ['#191739', '#754a9f', '#e97990', '#ffd798', '#171338'],
  sydney: ['#102f5b', '#236aab', '#b29ee2', '#fff1c8', '#0b2248'],
} as const;

function Palm() {
  return <path d="M0 0Q15 -35 11 -74Q5 -58 -20 -51Q-14 -67 6 -75Q-14 -79 -32 -68Q-15 -93 7 -81Q-3 -93 -18 -95Q-4 -104 12 -83Q21 -109 44 -101Q27 -96 18 -82Q40 -93 56 -74Q32 -83 20 -76Q38 -74 41 -52Q26 -67 16 -75Q23 -28 7 1Z" />;
}

function Temple() {
  return <path d="M-10 0V-19H-34Q-13 -22 -9 -35H-28Q-11 -39 -8 -50H-22Q-8 -52 -6 -64H-17Q-4 -72 0 -94Q4 -72 17 -64H6Q8 -52 22 -50H8Q11 -39 28 -35H9Q13 -22 34 -19H10V0Z" />;
}

function Silhouette({ city }: { city: keyof typeof scenes }) {
  if (city === 'siargao') return <>
    <path d="M0 147Q36 109 116 131L213 147Z M299 129H371L358 137H307ZM316 127V118H351V127M326 118L345 103V118"/>
    <g transform="translate(124 135) scale(1.17)"><Palm /></g>
    <g transform="translate(97 135) scale(-.81 .81)"><Palm /></g>
    <g transform="translate(172 143) scale(.65)"><Palm /></g>
  </>;
  if (city === 'bali') return <>
    <path d="M0 123L97 91L139 43L151 40L219 107L293 95L395 125L480 109V148H0Z" opacity=".55"/>
    <path d="M0 128L123 146L296 123L335 126L412 115L480 129V156H0Z"/>
    <g transform="translate(334 127) scale(1.15)"><Temple /></g>
    <g transform="translate(277 137) scale(.75)"><Temple /></g>
    <g transform="translate(396 125) scale(.57)"><Temple /></g>
  </>;
  if (city === 'manila') return <>
    <path d="M0 143V96H31V81H50V65H62V89H88V45H108V76H132V23H137V14H139V23H147V85H156V56H183V83H205V101H219V72H242V59H272V107H291V92H321V49H348V71H370V91H390V65H402V107H431V48H464V109H481V143Z"/>
    <path d="M95 54V110M101 54V90M139 32V84M165 64V118M173 64V96M250 66V126M258 66V119M266 66V125M328 59V111M338 59V117M442 62V109M453 62V98" stroke="#ffd890" strokeDasharray="2 5" strokeWidth="3" opacity=".68"/>
  </>;
  return <>
    <path d="M-10 111Q128 -67 269 111Q128 -38 -10 118M0 109H289V116H0ZM29 138V80H42V138M211 139V80H224V139"/>
    <path d="M60 57V110M81 45V110M103 37V110M126 34V110M148 35V110M170 42V110M193 52V110" stroke="currentColor" strokeWidth="2"/>
    <path d="M211 132H420L406 145H230Z"/>
    <path fill="#fcece0" d="M236 132Q223 96 190 84Q236 79 268 132ZM283 132Q266 70 237 53Q299 61 325 132ZM328 132Q337 82 398 70Q364 98 357 132ZM365 132Q386 99 426 100L404 132Z"/>
    <path fill="#9ea0c9" d="M253 132Q225 84 190 84Q223 96 236 132ZM307 132Q277 67 237 53Q266 70 283 132ZM328 132Q337 82 398 70Q355 88 346 132Z"/>
  </>;
}

export default function MarketSkyline({ slug }: { slug: string }) {
  if (!Object.hasOwn(scenes, slug)) return null;
  const city = slug as keyof typeof scenes;
  const [top, haze, water, sun, shore] = scenes[city];
  const gradient = 'market-sky-' + city;
  return <svg className="opal-print" aria-hidden="true" viewBox="0 0 480 176" preserveAspectRatio="xMidYMid slice" color={shore}>
    <defs>
      <linearGradient id={gradient} x2="0" y2="1">
        <stop stopColor={top}/><stop offset=".36" stopColor={haze}/><stop offset=".72" stopColor={water}/><stop offset="1" stopColor={shore}/>
      </linearGradient>
    </defs>
    <rect width="480" height="176" fill={`url(#${gradient})`}/>
    <g transform={city === 'bali' ? 'translate(188 74)' : 'translate(305 69)'} fill={sun}>
      <circle r="48" opacity=".12"/><circle r="36"/><circle r="55" stroke={sun} fill="none" opacity=".5"/>
    </g>
    <path d="M4 78h60m4 0h30M109 30h93M295 76h83m11 0h40M281 89h48M236 42h23M366 25h72M367 58h34" stroke={sun} opacity=".48"/>
    <path d="M0 125L30 101L102 125L168 113L225 130L319 113L357 118L438 84L480 115V176H0Z" fill={shore} opacity=".36"/>
    <path d="M0 129H480V176H0Z" fill={shore} opacity=".74"/>
    <path d="M41 146h29m46 1h70m-6 8h70m8 -15h41m-15 7h24m12 -4h42m15 -10h22m-32 16h88m-45 4h39m9 -16h12" stroke={sun} opacity=".64"/>
    <g fill={shore}><Silhouette city={city}/></g>
    <path d="M201 66q6 -2 10 4q2 -7 11 -9 M226 53q4 0 7 3q2 -5 9 -6" fill="none" stroke={shore} strokeWidth="1.8"/>
  </svg>;
}
