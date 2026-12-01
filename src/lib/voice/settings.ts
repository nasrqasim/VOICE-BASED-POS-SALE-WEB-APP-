import type { VoiceSettings } from './types';

const STORAGE_KEY = 'erp_voice_settings_v2';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: true,
  defaultLang: 'ur-PK',
  mode: 'single',
  continuous: true,
  ttsEnabled: true,
  ttsLang: 'en-PK',
  ttsRate: 1.0,
  autoStop: false,
  autoProcess: false,
  manualFallback: true,
  diagnosticsOpen: false,
};

export function loadVoiceSettings(): VoiceSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_VOICE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      ...DEFAULT_VOICE_SETTINGS,
      ...parsed,
      ttsRate:
        typeof parsed.ttsRate === 'number' && parsed.ttsRate >= 0.5 && parsed.ttsRate <= 2
          ? parsed.ttsRate
          : DEFAULT_VOICE_SETTINGS.ttsRate,
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
