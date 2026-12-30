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
      {/* Fine double inner border */}
      <rect
        x="14"
        y="14"
        width="212"
        height="292"
        rx="16"
        fill="none"
        stroke={accent}
        strokeOpacity="0.34"
        strokeWidth="1"
      />
      <rect
        x="22"
        y="22"
        width="196"
        height="276"
        rx="11"
        fill="none"
        stroke={accent}
        strokeOpacity="0.16"
        strokeWidth="0.75"
      />

      {/* Tier-specific subtle celestial geometry */}
      {tier === 'warmup' && (
        <g stroke={accent} fill="none" strokeOpacity="0.55">
          <circle cx="120" cy="145" r="46" strokeWidth="1" strokeDasharray="3 5" />
          <circle cx="120" cy="145" r="24" strokeWidth="1.2" />
          <circle cx="120" cy="145" r="4" fill={accent} />
        </g>
      )}

      {tier === 'star1' && (
        <g stroke={accent} fill="none">
          <circle cx="120" cy="145" r="52" strokeOpacity="0.28" strokeWidth="1" />
          <path
            d="M120 105 L127 138 L160 145 L127 152 L120 185 L113 152 L80 145 L113 138 Z"
            fill={accent}
            fillOpacity="0.22"
            strokeOpacity="0.8"
            strokeWidth="1.2"
          />
        </g>
      )}

      {tier === 'star2' && (
        <g stroke={accent} fill="none">
          <circle cx="106" cy="145" r="36" strokeOpacity="0.5" strokeWidth="1.1" />
          <circle cx="134" cy="145" r="36" strokeOpacity="0.5" strokeWidth="1.1" />
          <path
            d="M120 120 L125 140 L145 145 L125 150 L120 170 L115 150 L95 145 L115 140 Z"
            fill={accent}
            fillOpacity="0.3"
            strokeOpacity="0.85"
            strokeWidth="1"
          />
        </g>
      )}

      {tier === 'star3' && (
        <g stroke={accent} fill="none">
          <circle cx="120" cy="145" r="58" strokeOpacity="0.24" strokeWidth="1" />
          <circle cx="120" cy="145" r="38" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="2 4" />
          <polygon
            points="120,96 158,145 120,194 82,145"
            fill={accent}
            fillOpacity="0.12"
            strokeOpacity="0.72"
            strokeWidth="1.1"
          />
          <circle cx="120" cy="145" r="5" fill={accent} />
        </g>
      )}

      {tier === 'closing' && (
        <g stroke={accent} fill="none">
          <path
            d="M138 112 A 36 36 0 1 0 138 178 A 28 28 0 1 1 138 112 Z"
            fill={accent}
            fillOpacity="0.24"
            strokeOpacity="0.8"
            strokeWidth="1.2"
          />
          <circle cx="146" cy="128" r="2.5" fill={accent} />
          <circle cx="155" cy="148" r="1.8" fill={accent} />
        </g>
      )}

      {/* Corner anchors */}
      <circle cx="34" cy="34" r="2" fill={accent} fillOpacity="0.45" />
      <circle cx="206" cy="34" r="2" fill={accent} fillOpacity="0.45" />
      <circle cx="34" cy="286" r="2" fill={accent} fillOpacity="0.45" />
      <circle cx="206" cy="286" r="2" fill={accent} fillOpacity="0.45" />
    </svg>
  );
}
