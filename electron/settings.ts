import fs from 'fs';
import path from 'path';

export interface AppSettings {
  defaultViewMode: 'list' | 'grid';
  defaultCardSize: number;
  defaultFoldersExpanded: boolean;
  chorusMode: 'auto' | '20' | '30' | '40';
  seekStepSeconds: number; // 5 | 10 | 15
  onTrackEnded: 'next' | 'loop' | 'stop';
  autoPlayOnStep: boolean;
  videoAutoPlay: boolean;
  videoMutedDefault: boolean;
  sfxMaxDuration: number; // seconds threshold for short audio -> sfx
  audioEngine: 'auto' | 'mpv' | 'html5';
  webAudioDeviceId: string;
  mpvAudioDevice: string;
  audioExclusive: boolean;
  audioHighQualityResample: boolean;
  audioChannelMode: 'stereo' | 'left' | 'right' | 'mono';
  videoEngine: 'auto' | 'mpv' | 'html5';
  videoQualityPreset: 'high' | 'balanced' | 'fast';
  videoHdrToneMapping: boolean;
  closeToTray: boolean;
  minimizeToTray: boolean;
  menuBarLyrics: boolean;
  menuBarLyricsBilingual: boolean;
  menuBarLyricsMaxChars: number;
  customTaxonomy?: Record<string, Record<string, string[]>>;
  audioReclassifiedV1?: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultViewMode: 'list',
  defaultCardSize: 220,
  defaultFoldersExpanded: false,
  chorusMode: 'auto',
  seekStepSeconds: 10,
  onTrackEnded: 'next',
  autoPlayOnStep: true,
  videoAutoPlay: true,
  videoMutedDefault: false,
  sfxMaxDuration: 20,
  audioEngine: 'auto',
  webAudioDeviceId: '',
  mpvAudioDevice: 'auto',
  audioExclusive: false,
  audioHighQualityResample: true,
  audioChannelMode: 'stereo',
  videoEngine: 'auto',
  videoQualityPreset: 'high',
  videoHdrToneMapping: true,
  closeToTray: true,
  minimizeToTray: true,
  menuBarLyrics: true,
  menuBarLyricsBilingual: false,
  menuBarLyricsMaxChars: 24,
  audioReclassifiedV1: false,
};

export function readSettings(userDataPath: string): AppSettings {
  const filePath = path.join(userDataPath, 'settings.json');
  try {
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return { ...DEFAULT_SETTINGS, ...raw };
    }
  } catch {
    // ignore corrupt file
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(userDataPath: string, patch: Partial<AppSettings>): AppSettings {
  const next = { ...readSettings(userDataPath), ...patch };
  const filePath = path.join(userDataPath, 'settings.json');
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2));
  return next;
}
