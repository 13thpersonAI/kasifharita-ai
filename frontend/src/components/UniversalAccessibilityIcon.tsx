import React from 'react';

interface UniversalAccessibilityIconProps {
  className?: string;
}

/**
 * Global modern Universal Accessibility Symbol (UN / Apple HIG / Material 3 standard):
 * Welcoming human silhouette with open arms inside a circle — inclusive, empowering,
 * and free of outdated wheelchair iconography for reading, vision, and audio settings.
 */
export const UniversalAccessibilityIcon: React.FC<UniversalAccessibilityIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <circle cx="12" cy="12" r="9.5" />
    <circle cx="12" cy="7.5" r="1.35" fill="currentColor" stroke="none" />
    <path d="M7.75 10.6c2.6.55 5.9.55 8.5 0" />
    <path d="M12 11v3.6" />
    <path d="M9.6 18.2l2.4-3.6 2.4 3.6" />
  </svg>
);
