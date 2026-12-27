import {
  type AccessibilitySettings,
  REGION_MAP,
  type RegionId,
  type TtsVoiceId,
} from '../types/game';
import { setDefaultTtsRate, setDefaultTtsVoice } from './tts';

export const A11Y_STORAGE_KEY = 'kasifharita_a11y_v4';

export const DEFAULT_A11Y_SETTINGS: AccessibilitySettings = {
  dyslexiaMode: false,
  colorblindMode: false,
  ttsAutoRead: false,
  ttsRate: 1.0,
  ttsVoice: 'ahmet',
};

export interface RegionColorPalette {
  color: string;
  softFill: string;
  exploredFill: string;
  hoverFill: string;
  stroke: string;
  badgeBg: string;
  badgeText: string;
  contrastText: string;
}

/**
 * Scientifically validated Okabe-Ito colorblind-safe 7-region palette
 * (accessible for deuteranopia, protanopia, and tritanopia).
 */
export const OKABE_ITO_REGION_PALETTE: Record<RegionId, RegionColorPalette> = {
  marmara: {
    color: '#0072B2',
    softFill: '#CCE3F0',
    exploredFill: '#4DA0CE',
    hoverFill: '#005A8D',
    stroke: '#00446B',
    badgeBg: '#E6F1F8',
    badgeText: '#004C78',
    contrastText: '#FFFFFF',
  },
  ege: {
    color: '#009E73',
    softFill: '#CCECE3',
    exploredFill: '#4DBB9D',
    hoverFill: '#007E5C',
    stroke: '#005F45',
    badgeBg: '#E6F5F1',
    badgeText: '#00664A',
    contrastText: '#FFFFFF',
  },
  akdeniz: {
    color: '#E69F00',
    softFill: '#FAECCC',
    exploredFill: '#EDB945',
    hoverFill: '#B87F00',
    stroke: '#8A5F00',
    badgeBg: '#FDF5E6',
    badgeText: '#7A5200',
    contrastText: '#0F172A',
  },
  'ic-anadolu': {
    color: '#F0E442',
    softFill: '#FCF9D9',
    exploredFill: '#F4EB6E',
    hoverFill: '#C7BA1F',
    stroke: '#8C820B',
    badgeBg: '#FEFCE8',
    badgeText: '#665E00',
    contrastText: '#0F172A',
  },
  karadeniz: {
    color: '#56B4E9',
    softFill: '#DDF0FB',
    exploredFill: '#7FC5EE',
    hoverFill: '#2F9AD6',
    stroke: '#1E6F9E',
    badgeBg: '#EEF7FD',
    badgeText: '#0F537A',
    contrastText: '#0F172A',
  },
  'dogu-anadolu': {
    color: '#CC79A7',
    softFill: '#F5E4ED',
    exploredFill: '#D897BB',
    hoverFill: '#A85985',
    stroke: '#7E3E62',
    badgeBg: '#FAF1F6',
    badgeText: '#78345B',
    contrastText: '#FFFFFF',
  },
  'guneydogu-anadolu': {
    color: '#D55E00',
    softFill: '#F7DFCC',
    exploredFill: '#E08238',
    hoverFill: '#AA4B00',
    stroke: '#803800',
    badgeBg: '#FBEFE6',
    badgeText: '#8A3C00',
    contrastText: '#FFFFFF',
  },
};

export function getRegionPalette(
  regionId: RegionId,
  colorblindMode: boolean
): RegionColorPalette {
  if (colorblindMode) {
    return OKABE_ITO_REGION_PALETTE[regionId];
  }
  const meta = REGION_MAP[regionId];
  return {
    color: meta.color,
    softFill: meta.softFill,
    exploredFill: meta.exploredFill,
    hoverFill: meta.hoverFill,
    stroke: meta.stroke,
    badgeBg: meta.badgeBg,
    badgeText: meta.badgeText,
    contrastText: '#FFFFFF',
  };
}

export function loadA11ySettings(): AccessibilitySettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_A11Y_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_A11Y_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AccessibilitySettings>;
    const rawVoice = String(parsed.ttsVoice ?? '');
    const validVoice: TtsVoiceId =
      rawVoice === 'emel' || rawVoice === 'defne' ? 'emel' : 'ahmet';
    return {
      dyslexiaMode: Boolean(parsed.dyslexiaMode),
      colorblindMode: Boolean(parsed.colorblindMode),
      ttsAutoRead: Boolean(parsed.ttsAutoRead),
      ttsRate: parsed.ttsRate === 0.85 ? 0.85 : 1.0,
      ttsVoice: validVoice,
    };
  } catch {
    return { ...DEFAULT_A11Y_SETTINGS };
  }
}

export function saveA11ySettings(settings: AccessibilitySettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyA11yToDocument(settings: AccessibilitySettings): void {
  setDefaultTtsVoice(settings.ttsVoice);
  setDefaultTtsRate(settings.ttsRate);
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-dyslexia', String(settings.dyslexiaMode));
  document.documentElement.setAttribute('data-colorblind', String(settings.colorblindMode));
}
