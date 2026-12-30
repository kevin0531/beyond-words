import { CardTier } from '../types/game';
import { TIER_META } from '../data/deck';

interface CardBackArtProps {
  tier: CardTier;
}

export function CardBackArt({ tier }: CardBackArtProps) {
  const accent = TIER_META[tier].accentHex;

  return (
    <svg
      viewBox="0 0 240 320"
      className="w-full h-full pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* Fine double inner border kept close to card edges so text stays safely inside */}
      <rect
        x="10"
        y="10"
        width="220"
        height="300"
        rx="16"
        fill="none"
        stroke={accent}
        strokeOpacity="0.28"
        strokeWidth="1"
      />
      <rect
        x="16"
        y="16"
        width="208"
        height="288"
        rx="12"
        fill="none"
        stroke={accent}
        strokeOpacity="0.14"
        strokeWidth="0.75"
      />

      {/* Subtle celestial crest positioned in upper-middle zone, clear of center text */}
      <g opacity="0.48" transform="translate(0, -40)">
        {tier === 'warmup' && (
          <g stroke={accent} fill="none">
            <circle cx="120" cy="145" r="34" strokeWidth="1" strokeDasharray="3 5" strokeOpacity="0.65" />
            <circle cx="120" cy="145" r="18" strokeWidth="1" strokeOpacity="0.7" />
            <circle cx="120" cy="145" r="3" fill={accent} />
          </g>
        )}

        {tier === 'star1' && (
          <g stroke={accent} fill="none">
            <circle cx="120" cy="145" r="38" strokeOpacity="0.32" strokeWidth="1" />
            <path
              d="M120 116 L125 140 L149 145 L125 150 L120 174 L115 150 L91 145 L115 140 Z"
              fill={accent}
              fillOpacity="0.2"
              strokeOpacity="0.75"
              strokeWidth="1"
            />
          </g>
        )}

        {tier === 'star2' && (
          <g stroke={accent} fill="none">
            <circle cx="110" cy="145" r="26" strokeOpacity="0.5" strokeWidth="1" />
            <circle cx="130" cy="145" r="26" strokeOpacity="0.5" strokeWidth="1" />
            <path
              d="M120 126 L124 141 L139 145 L124 149 L120 164 L116 149 L101 145 L116 141 Z"
              fill={accent}
              fillOpacity="0.25"
              strokeOpacity="0.8"
              strokeWidth="1"
            />
          </g>
        )}

        {tier === 'star3' && (
          <g stroke={accent} fill="none">
            <circle cx="120" cy="145" r="42" strokeOpacity="0.26" strokeWidth="1" />
            <circle cx="120" cy="145" r="28" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="2 4" />
            <polygon
              points="120,108 148,145 120,182 92,145"
              fill={accent}
              fillOpacity="0.14"
              strokeOpacity="0.7"
              strokeWidth="1"
            />
            <circle cx="120" cy="145" r="3.5" fill={accent} />
          </g>
        )}

        {tier === 'closing' && (
          <g stroke={accent} fill="none">
            <path
              d="M134 120 A 28 28 0 1 0 134 170 A 22 22 0 1 1 134 120 Z"
              fill={accent}
              fillOpacity="0.22"
              strokeOpacity="0.78"
              strokeWidth="1.1"
            />
            <circle cx="140" cy="133" r="2" fill={accent} />
            <circle cx="147" cy="148" r="1.5" fill={accent} />
          </g>
        )}
      </g>

      {/* Corner anchors safely inside inner border */}
      <circle cx="28" cy="28" r="1.8" fill={accent} fillOpacity="0.45" />
      <circle cx="212" cy="28" r="1.8" fill={accent} fillOpacity="0.45" />
      <circle cx="28" cy="292" r="1.8" fill={accent} fillOpacity="0.45" />
      <circle cx="212" cy="292" r="1.8" fill={accent} fillOpacity="0.45" />
    </svg>
  );
}
