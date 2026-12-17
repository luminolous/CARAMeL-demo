/** Hero illustration: the caramel cube with a monocle, a speech bubble and a STOP tag. */
export function Mascot() {
  return (
    <div className="mascot">
      <div className="mascot-tile" />
      <div className="mascot-outline" />
      <svg
        className="mascot-body"
        width="240"
        height="250"
        viewBox="0 0 120 125"
        role="img"
        aria-label="Caramel, the monitor mascot"
      >
        <ellipse cx="60" cy="118" rx="40" ry="5" fill="#92400E" opacity="0.18" />
        <rect x="14" y="20" width="92" height="88" rx="24" fill="#D97706" />
        <rect x="14" y="20" width="92" height="88" rx="24" fill="#FBBF24" opacity="0.35" />
        <path
          d="M16 40 Q16 20 36 20 L84 20 Q104 20 104 40 L104 44 Q96 52 90 44 Q84 58 76 46 Q66 56 58 44 Q48 54 40 44 Q30 56 24 44 Q20 48 16 44 Z"
          fill="#FFFBEB"
        />
        <circle cx="44" cy="66" r="7" fill="#451A03" />
        <circle cx="46.5" cy="63.5" r="2.2" fill="#FFFFFF" />
        <circle cx="78" cy="66" r="11" fill="#FFFFFF" opacity="0.5" stroke="#78350F" strokeWidth="3" />
        <circle cx="78" cy="66" r="6" fill="#451A03" />
        <circle cx="80.5" cy="63.5" r="2" fill="#FFFFFF" />
        <path d="M88 74 L96 86" stroke="#78350F" strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="32" cy="80" rx="6" ry="3.5" fill="#FCA5A5" />
        <ellipse cx="90" cy="82" rx="5" ry="3" fill="#FCA5A5" />
        <path d="M54 82 Q60 88 66 82" stroke="#451A03" strokeWidth="3" fill="none" strokeLinecap="round" />
      </svg>
      <p className="mascot-speech">
        Not worth the tokens.
        <br />
        Stop here!
      </p>
      <p className="mascot-stop">STOP</p>
    </div>
  )
}
