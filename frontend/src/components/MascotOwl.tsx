import React from 'react';

export type OwlMood = 'happy' | 'thinking' | 'celebrating' | 'encouraging';

interface MascotOwlProps {
  mood?: OwlMood;
  size?: number;
  className?: string;
}

export const MascotOwl: React.FC<MascotOwlProps> = ({
  mood = 'happy',
  size = 56,
  className = '',
}) => {
  const isCelebrating = mood === 'celebrating';
  const isThinking = mood === 'thinking';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${isCelebrating ? 'animate-gentle-float' : ''} ${className}`}
      aria-label="Kaşif Baykuş"
      role="img"
    >
      {/* Warm circular badge backdrop */}
      <circle cx="48" cy="50" r="42" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="3" />

      {/* Explorer Pith Hat */}
      <ellipse cx="48" cy="24" rx="28" ry="6.5" fill="#D97706" />
      <path d="M27 23C28 11 37 7 48 7C59 7 68 11 69 23H27Z" fill="#F59E0B" />
      <rect x="28" y="19" width="40" height="4.5" rx="2" fill="#0EA5E9" />
      <circle cx="48" cy="21.25" r="2.6" fill="#FEF3C7" />

      {/* Owl Ears */}
      <path d="M27 32L22 23L35 28Z" fill="#92400E" />
      <path d="M69 32L74 23L61 28Z" fill="#92400E" />

      {/* Owl Body */}
      <ellipse cx="48" cy="57" rx="25" ry="26" fill="#B45309" />
      {/* Belly */}
      <ellipse cx="48" cy="64" rx="16" ry="16" fill="#FDE68A" />
      {/* Belly feathers */}
      <path d="M40 60Q43 63 46 60M50 60Q53 63 56 60M44 68Q48 71 52 68" stroke="#D97706" strokeWidth="2.2" strokeLinecap="round" />

      {/* Wings */}
      <path
        d={isCelebrating ? 'M24 52C14 44 13 33 21 31C26 35 28 45 26 55Z' : 'M24 48C17 53 17 66 25 71C28 65 28 55 24 48Z'}
        fill="#92400E"
      />
      <path
        d={isCelebrating ? 'M72 52C82 44 83 33 75 31C70 35 68 45 70 55Z' : 'M72 48C79 53 79 66 71 71C68 65 68 55 72 48Z'}
        fill="#92400E"
      />

      {/* Big Friendly Spectacle Eyes */}
      <circle cx="38" cy="44" r="10.5" fill="#FFFBEB" stroke="#78350F" strokeWidth="2.5" />
      <circle cx="58" cy="44" r="10.5" fill="#FFFBEB" stroke="#78350F" strokeWidth="2.5" />
      {/* Bridge of glasses */}
      <path d="M48.5 44H47.5" stroke="#0EA5E9" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="38" cy="44" r="11.3" stroke="#0EA5E9" strokeWidth="2" />
      <circle cx="58" cy="44" r="11.3" stroke="#0EA5E9" strokeWidth="2" />

      {/* Pupils */}
      {isCelebrating ? (
        <>
          <path d="M33 44.5Q38 39 43 44.5" stroke="#1E293B" strokeWidth="3" strokeLinecap="round" />
          <path d="M53 44.5Q58 39 63 44.5" stroke="#1E293B" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx={isThinking ? 39.5 : 38} cy={isThinking ? 42.5 : 44} r="4.5" fill="#1E293B" />
          <circle cx={isThinking ? 59.5 : 58} cy={isThinking ? 42.5 : 44} r="4.5" fill="#1E293B" />
          <circle cx={isThinking ? 41 : 39.5} cy={isThinking ? 41 : 42.5} r="1.6" fill="#FFFFFF" />
          <circle cx={isThinking ? 61 : 59.5} cy={isThinking ? 41 : 42.5} r="1.6" fill="#FFFFFF" />
        </>
      )}

      {/* Beak */}
      <path d="M48 48L43.5 54.5C46 56.5 50 56.5 52.5 54.5L48 48Z" fill="#F97316" stroke="#C2410C" strokeWidth="1.5" strokeLinejoin="round" />

      {/* Rosy Cheeks */}
      <ellipse cx="29" cy="52" rx="3.2" ry="2" fill="#FDA4AF" opacity="0.8" />
      <ellipse cx="67" cy="52" rx="3.2" ry="2" fill="#FDA4AF" opacity="0.8" />

      {/* Little Explorer Scarf */}
      <path d="M31 58Q48 64 65 58L63 63Q48 69 33 63Z" fill="#10B981" />

      {/* Sparkle stars when celebrating or thinking */}
      {isCelebrating && (
        <>
          <path d="M14 20L16 25L21 27L16 29L14 34L12 29L7 27L12 25Z" fill="#F59E0B" />
          <path d="M82 18L83.5 22L87.5 23.5L83.5 25L82 29L80.5 25L76.5 23.5L80.5 22Z" fill="#10B981" />
        </>
      )}
      {isThinking && (
        <circle cx="79" cy="24" r="5" fill="#0EA5E9" />
      )}
    </svg>
  );
};
