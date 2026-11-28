import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  Film,
  Flag,
  Flame,
  FolderOpen,
  Headphones,
  Heart,
  Info,
  Loader2,
  Minimize2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  StepBack,
  StepForward,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Asset,
  AssetLyricsData,
  AssetMarker,
  AudioOutputDevice,
  LyricCandidate,
  LyricLine,
  MpvAudioState,
  SubtitleTrackInfo,
} from '../types';
import {
  applyMediaSinkId,
  computeWaveformPeaks,
  formatAudioSpecShort,
  formatBitDepth,
  formatChannels,
  formatDuration,
  formatFileSize,
  formatSampleRate,
  isHiResAudio,
  isLosslessAudio,
} from '../utils/format';

interface ImmersivePlayerProps {
  open: boolean;
  suspended?: boolean;
  asset: Asset | null;
  isPlaying: boolean;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  activeBackend: 'html5' | 'mpv';
  mpvState: MpvAudioState | null;
  mpvAvailable: boolean;
  mpvAudioDevices: AudioOutputDevice[];
  settings: AppSettings;
  volume: number;
  muted: boolean;
  loop: boolean;
  speed: number;
  chorusPreview: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekAudio: (seconds: number) => void;
  onVolumeChange: (vol0to200: number) => void;
  onMutedChange: (muted: boolean) => void;
  onLoopChange: (loop: boolean) => void;
  onSpeedChange: (speed: number) => void;
  onToggleChorusPreview: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRate: (asset: Asset, rating: number) => void;
  onToggleFavorite: (asset: Asset) => void;
  onUpdateMarkers: (assetId: number, markers: AssetMarker[]) => void;
  onWaveformComputed: (assetId: number, peaksJson: string, duration: number) => void;
  onCoverFound?: (assetId: number, coverPath: string) => void;
  onOpenMpvCinema: (asset: Asset) => void;
  onMinimizeToTray?: () => void;
  onToast: (msg: string) => void;
}

function parseLrcClient(lrcText: string, tlyricText?: string): { lines: LyricLine[]; synced: boolean } {
  if (!lrcText || !lrcText.trim()) return { lines: [], synced: false };
  const parseRaw = (raw: string) => {
    const entries: Array<{ time: number; text: string }> = [];
    let hasTs = false;
    let offsetSec = 0;
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const off = line.match(/^\[offset:\s*(-?\d+)\s*\]$/i);
      if (off) {
        offsetSec = parseInt(off[1], 10) / 1000;
        continue;
      }
      if (/^\[(ti|ar|al|by|au|re|ve|kana|length):/i.test(line)) continue;
      const tsRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      const times: number[] = [];
      let m: RegExpExecArray | null;
      while ((m = tsRe.exec(line)) !== null) {
        hasTs = true;
        const fracRaw = m[3] || '0';
        const frac = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length);
        times.push(Math.max(0, parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac + offsetSec));
      }
      if (times.length > 0) {
        const text = line.replace(tsRe, '').trim();
        for (const t of times) {
          if (text && text !== '//') entries.push({ time: Number(t.toFixed(3)), text });
        }
      }
    }
    entries.sort((a, b) => a.time - b.time);
    return { entries, hasTs };
  };

  const main = parseRaw(lrcText);
  if (!main.hasTs || main.entries.length === 0) {
    return {
      lines: lrcText
        .split(/\r?\n/)
        .map((l) => l.replace(/\[[^\]]+\]/g, '').trim())
        .filter((l) => l && l !== '//')
        .map((text, idx) => ({ time: idx * 3, text })),
      synced: false,
    };
  }
  const trEntries = tlyricText?.trim() ? parseRaw(tlyricText).entries : [];
  const lines: LyricLine[] = main.entries.map((entry) => {
    let translation: string | undefined;
    if (trEntries.length > 0) {
      let bestDist = 0.45;
      for (const tr of trEntries) {
        const d = Math.abs(tr.time - entry.time);
        if (d <= bestDist) {
          bestDist = d;
          translation = tr.text;
        }
      }
      if (translation === entry.text) translation = undefined;
    }
    return { time: entry.time, text: entry.text, translation };
  });
  return { lines, synced: true };
}

type LyricFontId = 'modern' | 'serif' | 'rounded' | 'kaiti';
type KaraokeThemeId = 'aurora' | 'neon' | 'gold' | 'cyber';

const LYRIC_FONT_PRESETS: Record<
  LyricFontId,
  { id: LyricFontId; label: string; fontFamily: string; fontWeight: number; letterSpacing: string }
> = {
  modern: {
    id: 'modern',
    label: '现代极简',
    fontFamily: '"SF Pro Display", "PingFang SC", "Hiragino Sans GB", -apple-system, sans-serif',
    fontWeight: 700,
    letterSpacing: '-0.02em',
  },
  serif: {
    id: 'serif',
    label: '诗意衬线',
    fontFamily: '"Songti SC", "STSong", "New York", Georgia, serif',
    fontWeight: 700,
    letterSpacing: '0.025em',
  },
  rounded: {
    id: 'rounded',
    label: '潮流圆体',
    fontFamily: '"SF Pro Rounded", "Yuanti SC", "Hiragino Maru Gothic ProN", sans-serif',
    fontWeight: 700,
    letterSpacing: '-0.01em',
  },
  kaiti: {
    id: 'kaiti',
    label: '古风楷韵',
    fontFamily: '"Kaiti SC", "STKaiti", Baskerville, serif',
    fontWeight: 600,
    letterSpacing: '0.04em',
  },
};

const KARAOKE_THEMES: Record<
  KaraokeThemeId,
  {
    id: KaraokeThemeId;
    label: string;
    dot: string;
    sweepStart: string;
    sweepMid: string;
    sweepEnd: string;
    glowColor: string;
    sungShadow: string;
    orbA: string;
    orbB: string;
    waveStart: string;
    waveEnd: string;
    playhead: string;
    cardBorder: string;
    cardGlow: string;
    translationColor: string;
  }
> = {
  aurora: {
    id: 'aurora',
    label: '极光冰蓝',
    dot: '#38bdf8',
    sweepStart: '#ffffff',
    sweepMid: '#bae6fd',
    sweepEnd: '#38bdf8',
    glowColor: 'rgba(56, 189, 248, 0.85)',
    sungShadow: '0 0 18px rgba(56, 189, 248, 0.45)',
    orbA: 'rgba(37, 99, 235, 0.34)',
    orbB: 'rgba(139, 92, 246, 0.28)',
    waveStart: '#38bdf8',
    waveEnd: '#818cf8',
    playhead: '#bae6fd',
    cardBorder: 'rgba(56, 189, 248, 0.35)',
    cardGlow: '0 14px 40px -12px rgba(56, 189, 248, 0.30)',
    translationColor: '#bae6fd',
  },
  neon: {
    id: 'neon',
    label: '霓虹粉紫',
    dot: '#e879f9',
    sweepStart: '#ffffff',
    sweepMid: '#fbcfe8',
    sweepEnd: '#c084fc',
    glowColor: 'rgba(232, 121, 249, 0.85)',
    sungShadow: '0 0 18px rgba(232, 121, 249, 0.48)',
    orbA: 'rgba(217, 70, 239, 0.30)',
    orbB: 'rgba(99, 102, 241, 0.30)',
    waveStart: '#f472b6',
    waveEnd: '#a855f7',
    playhead: '#fbcfe8',
    cardBorder: 'rgba(232, 121, 249, 0.36)',
    cardGlow: '0 14px 40px -12px rgba(232, 121, 249, 0.30)',
    translationColor: '#fbcfe8',
  },
  gold: {
    id: 'gold',
    label: '鎏金舞台',
    dot: '#fbbf24',
    sweepStart: '#ffffff',
    sweepMid: '#fef08a',
    sweepEnd: '#f59e0b',
    glowColor: 'rgba(251, 191, 36, 0.85)',
    sungShadow: '0 0 18px rgba(251, 191, 36, 0.45)',
    orbA: 'rgba(245, 158, 11, 0.30)',
    orbB: 'rgba(244, 63, 94, 0.24)',
    waveStart: '#fbbf24',
    waveEnd: '#fb7185',
    playhead: '#fef08a',
    cardBorder: 'rgba(251, 191, 36, 0.38)',
    cardGlow: '0 14px 40px -12px rgba(251, 191, 36, 0.28)',
    translationColor: '#fde68a',
  },
  cyber: {
    id: 'cyber',
    label: '翡翠赛博',
    dot: '#2dd4bf',
    sweepStart: '#ffffff',
    sweepMid: '#a7f3d0',
    sweepEnd: '#2dd4bf',
    glowColor: 'rgba(45, 212, 191, 0.85)',
    sungShadow: '0 0 18px rgba(45, 212, 191, 0.45)',
    orbA: 'rgba(16, 185, 129, 0.30)',
    orbB: 'rgba(6, 182, 212, 0.28)',
    waveStart: '#34d399',
    waveEnd: '#22d3ee',
    playhead: '#a7f3d0',
    cardBorder: 'rgba(45, 212, 191, 0.35)',
    cardGlow: '0 14px 40px -12px rgba(45, 212, 191, 0.28)',
    translationColor: '#a7f3d0',
  },
};

interface TimedToken {
  text: string;
  start: number; // 0..1 within line
  end: number;   // 0..1 within line
  isSpace: boolean;
}

function tokenizeKaraokeLine(text: string): TimedToken[] {
  const parts = text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]|[^\s\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+|\s+/g) || [text];
  const weights = parts.map((p) => {
    if (/^\s+$/.test(p)) return 0.15;
    if (/^[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]$/.test(p)) return 1.0;
    return Math.max(0.8, Math.min(2.6, p.length * 0.42));
  });
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return parts.map((p, idx) => {
    const w = weights[idx];
    const start = acc / total;
    acc += w;
    const end = idx === parts.length - 1 ? 1 : acc / total;
    return { text: p, start, end, isSpace: /^\s+$/.test(p) };
  });
}

export const ImmersivePlayer: React.FC<ImmersivePlayerProps> = ({
  open,
  suspended = false,
  asset,
  isPlaying,
  audioRef,
  activeBackend,
  mpvState,
  mpvAvailable,
  mpvAudioDevices,
  settings,
  volume,
  muted,
  loop,
  speed,
  chorusPreview,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeekAudio,
  onVolumeChange,
  onMutedChange,
  onLoopChange,
  onSpeedChange,
  onToggleChorusPreview,
  onUpdateSettings,
  onRate,
  onToggleFavorite,
  onUpdateMarkers,
  onWaveformComputed,
  onCoverFound,
  onOpenMpvCinema,
  onMinimizeToTray,
  onToast,
}) => {
  const isAudioAsset = asset?.media_type === 'music' || asset?.media_type === 'sfx';
  const isVideoAsset = asset?.media_type === 'video';

  // --- Shared Audio Progress State ---
  const [htmlTime, setHtmlTime] = useState(0);
  const [htmlDuration, setHtmlDuration] = useState(0);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [isScrubbingAudio, setIsScrubbingAudio] = useState(false);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveContainerRef = useRef<HTMLDivElement | null>(null);
  const [waveWidth, setWaveWidth] = useState(0);

  const isMpvActive = activeBackend === 'mpv' && mpvState?.assetId === asset?.id;
  const audioCurrentTime = isMpvActive ? mpvState?.currentTime || 0 : htmlTime;
  const audioDuration =
    isMpvActive && (mpvState?.duration || 0) > 0
      ? mpvState!.duration
      : htmlDuration || asset?.duration || 0;

  // --- Lyrics State ---
  const [lyricsData, setLyricsData] = useState<AssetLyricsData | null>(null);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [showLyricSearch, setShowLyricSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingCands, setSearchingCands] = useState(false);
  const [candidates, setCandidates] = useState<LyricCandidate[]>([]);
  const [lyricFontSize, setLyricFontSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem('fe-lyric-size') || '22');
    return Number.isFinite(saved) && saved >= 14 && saved <= 38 ? saved : 22;
  });
  const [lyricFontId, setLyricFontId] = useState<LyricFontId>(() => {
    const saved = localStorage.getItem('fe-lyric-font') as LyricFontId;
    return saved && saved in LYRIC_FONT_PRESETS ? saved : 'modern';
  });
  const [karaokeThemeId, setKaraokeThemeId] = useState<KaraokeThemeId>(() => {
    const saved = localStorage.getItem('fe-lyric-theme') as KaraokeThemeId;
    return saved && saved in KARAOKE_THEMES ? saved : 'aurora';
  });
  const [smoothAudioTime, setSmoothAudioTime] = useState(0);
  const smoothAnchorRef = useRef<{ baseTime: number; perfTs: number }>({ baseTime: 0, perfTs: performance.now() });
  const [userScrollingLyrics, setUserScrollingLyrics] = useState(false);
  const scrollResumeTimerRef = useRef<number | null>(null);
  const lyricLineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lyricContainerRef = useRef<HTMLDivElement | null>(null);
  const lyricSearchInputRef = useRef<HTMLInputElement | null>(null);

  // --- Video Cinema Mode State ---
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoPaused, setVideoPaused] = useState(false);
  const [videoSpeed, setVideoSpeed] = useState(1);
  const [videoError, setVideoError] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [subTracks, setSubTracks] = useState<SubtitleTrackInfo[]>([]);
  const [activeSubId, setActiveSubId] = useState<string>('off');
  const [subCues, setSubCues] = useState<LyricLine[]>([]);
  const [loadingSub, setLoadingSub] = useState(false);
  const [subOffsetMs, setSubOffsetMs] = useState(0);
  const [subFontSize, setSubFontSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem('fe-sub-size') || '24');
    return Number.isFinite(saved) && saved >= 14 && saved <= 44 ? saved : 24;
  });
  const [showSubPanel, setShowSubPanel] = useState(true);
  const [subSearch, setSubSearch] = useState('');
  const [showOsdInfo, setShowOsdInfo] = useState(false);
  const [videoHoverRatio, setVideoHoverRatio] = useState<number | null>(null);
  const [spritePreviewUrl, setSpritePreviewUrl] = useState<string | null>(null);

  // Keyboard shortcuts inside Immersive Player (paused whenever Settings or another top modal is open)
  useEffect(() => {
    if (!open || !asset || suspended) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const inInput = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showLyricSearch) setShowLyricSearch(false);
        else onClose();
        return;
      }
      if (inInput) return;

      if (e.key === 'Tab' && isVideoAsset) {
        e.preventDefault();
        setShowOsdInfo((v) => !v);
      } else if (isVideoAsset && videoRef.current) {
        if (e.code === 'Space') {
          e.preventDefault();
          if (videoRef.current.paused) videoRef.current.play().catch(() => {});
          else videoRef.current.pause();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - settings.seekStepSeconds);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          videoRef.current.currentTime = Math.min(
            videoRef.current.duration || 0,
            videoRef.current.currentTime + settings.seekStepSeconds
          );
        } else if (e.key === ',') {
          videoRef.current.pause();
          videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 1 / 30);
        } else if (e.key === '.') {
          videoRef.current.pause();
          videoRef.current.currentTime += 1 / 30;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, suspended, asset, isVideoAsset, showLyricSearch, settings.seekStepSeconds, onClose]);

  // Sub-second 60fps time interpolation for silky Karaoke sweep & live equalizer
  useEffect(() => {
    smoothAnchorRef.current = { baseTime: audioCurrentTime, perfTs: performance.now() };
    setSmoothAudioTime((prev) => (!isPlaying || Math.abs(prev - audioCurrentTime) > 0.35 ? audioCurrentTime : prev));
  }, [audioCurrentTime, isPlaying, asset?.id]);

  useEffect(() => {
    if (!open || !isAudioAsset || !isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const elapsed = ((performance.now() - smoothAnchorRef.current.perfTs) / 1000) * (speed || 1);
      const next = Math.min(audioDuration || 999999, smoothAnchorRef.current.baseTime + Math.max(0, elapsed));
      setSmoothAudioTime(next);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, isAudioAsset, isPlaying, speed, audioDuration]);

  // Sync HTML5 audio time
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const sync = () => {
      setHtmlTime(audio.currentTime || 0);
      if (audio.duration && Number.isFinite(audio.duration)) setHtmlDuration(audio.duration);
    };
    sync();
    audio.addEventListener('timeupdate', sync);
    audio.addEventListener('loadedmetadata', sync);
    return () => {
      audio.removeEventListener('timeupdate', sync);
      audio.removeEventListener('loadedmetadata', sync);
    };
  }, [audioRef, asset?.id, open]);

  // Observe waveform container width
  useEffect(() => {
    if (!open || !isAudioAsset) return;
    const el = waveContainerRef.current;
    if (!el) return;
    const upd = () => setWaveWidth(el.clientWidth);
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, isAudioAsset]);

  // Load waveform peaks
  useEffect(() => {
    if (!open || !asset || !isAudioAsset) return;
    if (asset.waveform_json) {
      try {
        const parsed = JSON.parse(asset.waveform_json);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPeaks(parsed);
          return;
        }
      } catch {}
    }
    setPeaks(Array.from({ length: 120 }, (_, i) => 0.18 + ((i * 23) % 45) / 100));
    let cancelled = false;
    const controller = new AbortController();
    const url = window.eagle.mediaUrl(asset.path);
    computeWaveformPeaks(url, 120, controller.signal)
      .then(({ peaks: computed, duration: d }) => {
        if (cancelled) return;
        setPeaks(computed);
        onWaveformComputed(asset.id, JSON.stringify(computed), d);
      })
      .catch(() => {
        if (cancelled) return;
        window.eagle.extractWaveformFfmpeg(asset.path).then((res) => {
          if (cancelled || !res) return;
          setPeaks(res.peaks);
          onWaveformComputed(asset.id, JSON.stringify(res.peaks), res.duration);
        });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, asset?.id, isAudioAsset]);

  const markers: AssetMarker[] = useMemo(() => {
    if (!asset?.markers_json) return [];
    try {
      return JSON.parse(asset.markers_json);
    } catch {
      return [];
    }
  }, [asset?.markers_json]);

  // Draw audio waveform canvas with active Karaoke theme gradient & glowing playhead
  useEffect(() => {
    if (!open || !isAudioAsset) return;
    const canvas = waveCanvasRef.current;
    const container = waveContainerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const data = peaks.length > 0 ? peaks : Array.from({ length: 120 }, () => 0.15);
    const displayTime = isPlaying ? smoothAudioTime : audioCurrentTime;
    const progress = audioDuration > 0 ? Math.min(1, displayTime / audioDuration) : 0;
    const gap = 2;
    const barWidth = Math.max(1, (width - gap * (data.length - 1)) / data.length);
    const centerY = height / 2;
    const activeTheme = KARAOKE_THEMES[karaokeThemeId];
    const playedGrad = ctx.createLinearGradient(0, 0, width, 0);
    playedGrad.addColorStop(0, activeTheme.waveStart);
    playedGrad.addColorStop(1, activeTheme.waveEnd);

    for (let i = 0; i < data.length; i++) {
      const ratio = i / data.length;
      const barH = Math.max(3, data[i] * (height - 10));
      const x = i * (barWidth + gap);
      const y = centerY - barH / 2;
      if (ratio <= progress) ctx.fillStyle = playedGrad;
      else if (hoverRatio !== null && ratio <= hoverRatio) ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      else ctx.fillStyle = 'rgba(255, 255, 255, 0.20)';
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, 1.5);
      ctx.fill();
    }

    if (progress > 0 && progress < 1) {
      const px = progress * width;
      ctx.save();
      ctx.shadowColor = activeTheme.glowColor;
      ctx.shadowBlur = 10;
      ctx.fillStyle = activeTheme.playhead;
      ctx.fillRect(px - 1, 2, 2, height - 4);
      ctx.restore();
    }

    if (audioDuration > 0 && markers.length > 0) {
      for (const m of markers) {
        const mx = Math.max(2, Math.min(width - 2, (m.time / audioDuration) * width));
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(mx - 1, 0, 2, height);
        ctx.beginPath();
        ctx.arc(mx, 4, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [open, isAudioAsset, isPlaying, peaks, smoothAudioTime, audioCurrentTime, audioDuration, hoverRatio, markers, waveWidth, karaokeThemeId]);

  const seekAudioByClientX = (clientX: number, targetEl: HTMLCanvasElement, autoPlay = false) => {
    if (!audioDuration) return;
    const rect = targetEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeekAudio(ratio * audioDuration);
    if (autoPlay && !isPlaying) onTogglePlay();
  };

  useEffect(() => {
    if (!isScrubbingAudio) return;
    const onMove = (e: MouseEvent) => {
      if (waveCanvasRef.current) seekAudioByClientX(e.clientX, waveCanvasRef.current, false);
    };
    const onUp = () => setIsScrubbingAudio(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isScrubbingAudio, audioDuration]);

  // Fetch / Resolve Lyrics for current audio asset
  useEffect(() => {
    if (!open || !asset || !isAudioAsset) {
      setLyricsData(null);
      setCandidates([]);
      setShowLyricSearch(false);
      lyricLineRefs.current = [];
      return;
    }
    let cancelled = false;
    setLoadingLyrics(true);
    setLyricsData(null);
    setCandidates([]);
    setShowLyricSearch(false);
    setUserScrollingLyrics(false);
    lyricLineRefs.current = [];
    if (lyricContainerRef.current) {
      lyricContainerRef.current.scrollTop = 0;
    }
    setSearchQuery(asset.name);
    window.eagle
      .getLyrics(asset.id, false)
      .then((data) => {
        if (cancelled) return;
        setLyricsData(data);
        if (data?.coverPath && !asset.thumbnail_path) {
          onCoverFound?.(asset.id, data.coverPath);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLyrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, asset?.id, isAudioAsset]);

  useEffect(() => {
    if (!showLyricSearch) return;
    const raf = requestAnimationFrame(() => {
      lyricSearchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [showLyricSearch]);

  // Active lyric index calculation + pre-tokenized karaoke lines + live audio energy
  const lyricFont = LYRIC_FONT_PRESETS[lyricFontId];
  const karaokeTheme = KARAOKE_THEMES[karaokeThemeId];
  const displayAudioTime = isPlaying ? smoothAudioTime : audioCurrentTime;
  const effectiveAudioTime = displayAudioTime + (lyricsData?.offsetMs || 0) / 1000;

  const tokenizedLines = useMemo(() => {
    if (!lyricsData?.lines) return [];
    return lyricsData.lines.map((line) => tokenizeKaraokeLine(line.text));
  }, [lyricsData?.lines]);

  const liveEnergy = useMemo(() => {
    if (!isPlaying || peaks.length === 0 || audioDuration <= 0) return 0.15;
    const idx = Math.max(0, Math.min(peaks.length - 1, Math.floor((displayAudioTime / audioDuration) * peaks.length)));
    return peaks[idx] ?? 0.35;
  }, [isPlaying, peaks, displayAudioTime, audioDuration]);

  const eqBars = useMemo(() => {
    const count = 16;
    if (!isPlaying) return Array.from({ length: count }, () => 0.14);
    const centerIdx =
      peaks.length > 0 && audioDuration > 0
        ? Math.floor((displayAudioTime / audioDuration) * peaks.length)
        : 0;
    return Array.from({ length: count }, (_, i) => {
      const sampleIdx = peaks.length > 0 ? (centerIdx + i * 2) % peaks.length : 0;
      const base = peaks.length > 0 ? peaks[sampleIdx] || 0.3 : 0.45;
      const harmonic = 0.55 + 0.45 * Math.sin(displayAudioTime * (7.5 + (i % 5) * 1.4) + i * 0.85);
      return Math.max(0.14, Math.min(1, base * harmonic * 1.15));
    });
  }, [isPlaying, peaks, displayAudioTime, audioDuration]);

  const activeLyricIndex = useMemo(() => {
    if (!lyricsData || !lyricsData.synced || lyricsData.lines.length === 0) return -1;
    const lines = lyricsData.lines;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time <= effectiveAudioTime + 0.08) idx = i;
      else break;
    }
    return idx;
  }, [lyricsData, effectiveAudioTime]);

  // Auto-scroll active lyric line strictly inside lyricContainerRef (never scrolls outer page)
  useEffect(() => {
    if (!open || !isAudioAsset || userScrollingLyrics || activeLyricIndex < 0) return;
    const container = lyricContainerRef.current;
    const el = lyricLineRefs.current[activeLyricIndex];
    if (container && el) {
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const targetTop =
        container.scrollTop + (eRect.top - cRect.top) - container.clientHeight / 2 + eRect.height / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [activeLyricIndex, open, isAudioAsset, userScrollingLyrics]);

  const handleLyricsWheel = () => {
    setUserScrollingLyrics(true);
    if (scrollResumeTimerRef.current) window.clearTimeout(scrollResumeTimerRef.current);
    scrollResumeTimerRef.current = window.setTimeout(() => {
      setUserScrollingLyrics(false);
    }, 3200);
  };

  const handleSearchCandidates = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchingCands(true);
    try {
      const list = await window.eagle.searchLyricCandidates(searchQuery.trim(), audioDuration);
      setCandidates(list);
    } finally {
      setSearchingCands(false);
    }
  };

  const applyCandidate = async (cand: LyricCandidate) => {
    if (!asset) return;
    const parsed = parseLrcClient(cand.lrc, cand.tlyric);
    const next: AssetLyricsData = {
      assetId: asset.id,
      source: cand.source,
      title: cand.title,
      artist: cand.artist,
      album: cand.album,
      coverPath: lyricsData?.coverPath || asset.thumbnail_path,
      synced: parsed.synced,
      instrumental: Boolean(cand.instrumental && parsed.lines.length === 0),
      offsetMs: 0,
      lrc: cand.lrc,
      tlyric: cand.tlyric,
      lines: parsed.lines,
    };
    setLyricsData(next);
    await window.eagle.saveLyrics(asset.id, next);
    setShowLyricSearch(false);
    onToast(`已切换歌词：${cand.title} (${cand.source.toUpperCase()})`);
  };

  const adjustLyricOffset = async (deltaMs: number) => {
    if (!asset || !lyricsData) return;
    const next: AssetLyricsData = {
      ...lyricsData,
      offsetMs: deltaMs === 0 ? 0 : lyricsData.offsetMs + deltaMs,
    };
    setLyricsData(next);
    await window.eagle.saveLyrics(asset.id, next);
  };

  const toggleInstrumental = async () => {
    if (!asset) return;
    const base: AssetLyricsData = lyricsData || {
      assetId: asset.id,
      source: 'local',
      title: asset.name,
      synced: false,
      instrumental: false,
      offsetMs: 0,
      lrc: '',
      lines: [],
    };
    const next: AssetLyricsData = { ...base, instrumental: !base.instrumental };
    setLyricsData(next);
    await window.eagle.saveLyrics(asset.id, next);
    onToast(next.instrumental ? '已标记为纯音乐' : '已取消纯音乐标记');
  };

  // --- Video Subtitles & Cinema Setup ---
  useEffect(() => {
    if (!open || !asset || !isVideoAsset) return;
    setVideoError(false);
    setVideoTime(0);
    setVideoDuration(asset.duration || 0);
    setVideoPaused(!settings.videoAutoPlay);
    setVideoSpeed(1);
    setLoopA(null);
    setLoopB(null);
    setSubOffsetMs(0);
    setSubSearch('');
    setSpritePreviewUrl(asset.sprite_path ? window.eagle.mediaUrl(asset.sprite_path) : null);

    let cancelled = false;
    setLoadingSub(true);
    window.eagle
      .listVideoSubtitles(asset.path)
      .then(async (tracks) => {
        if (cancelled) return;
        setSubTracks(tracks);
        const firstTextTrack = tracks.find((t) => !t.bitmapOnly);
        if (firstTextTrack) {
          setActiveSubId(firstTextTrack.id);
          const cues = await window.eagle.loadVideoSubtitle(asset.path, firstTextTrack);
          if (!cancelled) setSubCues(cues);
        } else {
          setActiveSubId('off');
          setSubCues([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSub(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, asset?.id, isVideoAsset]);

  // Apply web audio output sinkId & A-B loop on <video>
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !open || !isVideoAsset) return;
    if (settings.webAudioDeviceId) {
      applyMediaSinkId(v, settings.webAudioDeviceId);
    }
    v.playbackRate = videoSpeed;
    v.volume = muted ? 0 : Math.min(1, volume / 100);
    v.muted = muted || settings.videoMutedDefault;
  }, [open, isVideoAsset, settings.webAudioDeviceId, settings.videoMutedDefault, videoSpeed, volume, muted, asset?.id]);

  const handleSelectSubTrack = async (trackId: string) => {
    setActiveSubId(trackId);
    if (trackId === 'off' || !asset) {
      setSubCues([]);
      return;
    }
    const track = subTracks.find((t) => t.id === trackId);
    if (!track) return;
    if (track.bitmapOnly) {
      onToast('图形字幕 (PGS/DVD) 请点击右上角「mpv 影院硬解」渲染');
      setSubCues([]);
      return;
    }
    setLoadingSub(true);
    try {
      const cues = await window.eagle.loadVideoSubtitle(asset.path, track);
      setSubCues(cues);
    } finally {
      setLoadingSub(false);
    }
  };

  const handleVideoDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const files = Array.from(e.dataTransfer.files);
    for (const f of files) {
      const p = (f as File & { path?: string }).path;
      if (p && /\.(srt|ass|ssa|vtt)$/i.test(p)) {
        const loaded = await window.eagle.loadSubtitlePath(p);
        if (loaded) {
          const customTrack: SubtitleTrackInfo = {
            id: `ext:${p}`,
            kind: 'external',
            label: loaded.label,
            path: p,
          };
          setSubTracks((prev) => [customTrack, ...prev.filter((t) => t.id !== customTrack.id)]);
          setActiveSubId(customTrack.id);
          setSubCues(loaded.cues);
          onToast(`已加载字幕：${loaded.label} (${loaded.cues.length} 条)`);
          return;
        }
      }
    }
  };

  const effectiveVideoTime = videoTime + subOffsetMs / 1000;
  const activeVideoCues = useMemo(() => {
    if (activeSubId === 'off' || subCues.length === 0) return [];
    return subCues.filter((c) => {
      const end = c.endTime !== undefined && c.endTime > c.time ? c.endTime : c.time + 4;
      return effectiveVideoTime >= c.time && effectiveVideoTime <= end;
    });
  }, [activeSubId, subCues, effectiveVideoTime]);

  const filteredSubCues = useMemo(() => {
    const kw = subSearch.trim().toLowerCase();
    if (!kw) return subCues;
    return subCues.filter((c) => c.text.toLowerCase().includes(kw));
  }, [subCues, subSearch]);

  const captureVideoFrame = () => {
    const v = videoRef.current;
    if (!v || !asset) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth || 1280;
    canvas.height = v.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const link = document.createElement('a');
    link.download = `${asset.name}_${Math.floor(v.currentTime)}s.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    onToast('已导出当前帧高清截图');
  };

  if (!open || !asset) return null;

  const coverSrc =
    lyricsData?.coverPath || asset.thumbnail_path
      ? window.eagle.mediaUrl(lyricsData?.coverPath || asset.thumbnail_path || '')
      : null;

  const specSummary = formatAudioSpecShort(asset);
  const currentDeviceLabel =
    activeBackend === 'mpv'
      ? mpvAudioDevices.find((d) => d.id === settings.mpvAudioDevice)?.label || settings.mpvAudioDevice
      : '系统默认音频输出';

  // =========================================================================
  // RENDER VIDEO CINEMA IMMERSIVE VIEW
  // =========================================================================
  if (isVideoAsset) {
    return (
      <div
        className="fixed inset-0 z-40 bg-[#08090c] text-white flex flex-col select-none"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleVideoDrop}
      >
        {/* Top Cinema Bar (padded right of macOS traffic lights) */}
        <header className="relative z-30 h-12 pl-[88px] pr-5 border-b border-white/10 bg-black/50 backdrop-blur flex items-center justify-between gap-3 shrink-0 drag-region">
          <div className="flex items-center gap-3 min-w-0 no-drag">
            <button
              onClick={onClose}
              title="返回素材库 (Esc)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[12px] shrink-0"
            >
              <ChevronDown className="w-4 h-4" />
              返回素材库
            </button>
            <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-purple-600/30 text-purple-300 font-semibold shrink-0">
              {asset.ext}
            </span>
            <h2 className="text-[13px] font-semibold truncate">{asset.name}</h2>
            <span className="text-[11px] text-zinc-400 shrink-0 hidden md:inline">
              {asset.width > 0 ? `${asset.width}×${asset.height}` : ''}
              {asset.video_codec ? ` · ${asset.video_codec}` : ''}
              {asset.fps > 0 ? ` · ${asset.fps}fps` : ''}
              {asset.hdr_type ? ` · ${asset.hdr_type}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[11px] no-drag">
            {/* Subtitle Selector */}
            <div className="flex items-center gap-1 bg-white/10 rounded-lg px-2 py-1">
              <Captions className="w-3.5 h-3.5 text-blue-400" />
              <select
                value={activeSubId}
                onChange={(e) => handleSelectSubTrack(e.target.value)}
                className="bg-transparent focus:outline-none max-w-[170px] cursor-pointer text-[11px]"
              >
                <option value="off" className="bg-zinc-900">
                  关闭字幕
                </option>
                {subTracks.map((t) => (
                  <option key={t.id} value={t.id} className="bg-zinc-900">
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={async () => {
                const loaded = await window.eagle.importSubtitleDialog();
                if (loaded) {
                  const id = `ext:${Date.now()}`;
                  setSubTracks((prev) => [{ id, kind: 'external', label: loaded.label }, ...prev]);
                  setActiveSubId(id);
                  setSubCues(loaded.cues);
                  onToast(`已加载字幕：${loaded.label}`);
                }
              }}
              title="选择本地 .srt / .ass / .vtt 字幕文件（也支持直接拖入画面）"
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1"
            >
              <Upload className="w-3.5 h-3.5" />
              载入字幕
            </button>

            <div className="hidden lg:flex items-center gap-0.5 bg-white/10 rounded-lg px-1.5 py-0.5">
              <button
                onClick={() => setSubOffsetMs((o) => o - 200)}
                className="px-1.5 py-0.5 hover:bg-white/10 rounded"
                title="字幕提前 0.2 秒"
              >
                -0.2s
              </button>
              <button
                onClick={() => setSubOffsetMs(0)}
                className="px-1.5 py-0.5 text-zinc-300 tabular-nums"
                title="点击重置字幕时间轴偏移"
              >
                {subOffsetMs === 0 ? '同步' : `${subOffsetMs > 0 ? '+' : ''}${(subOffsetMs / 1000).toFixed(1)}s`}
              </button>
              <button
                onClick={() => setSubOffsetMs((o) => o + 200)}
                className="px-1.5 py-0.5 hover:bg-white/10 rounded"
                title="字幕延后 0.2 秒"
              >
                +0.2s
              </button>
            </div>

            <div className="flex items-center bg-white/10 rounded-lg overflow-hidden border border-white/10">
              <button
                onClick={() => {
                  const next = Math.max(14, subFontSize - 2);
                  setSubFontSize(next);
                  localStorage.setItem('fe-sub-size', String(next));
                }}
                disabled={subFontSize <= 14}
                title="缩小字幕字号"
                className="px-2 py-1 hover:bg-white/15 disabled:opacity-35"
              >
                A-
              </button>
              <button
                onClick={() => {
                  setSubFontSize(24);
                  localStorage.setItem('fe-sub-size', '24');
                }}
                title="点击恢复默认字幕字号 (24px)"
                className="px-1.5 py-1 text-zinc-300 tabular-nums border-x border-white/10 hover:bg-white/10"
              >
                {subFontSize}
              </button>
              <button
                onClick={() => {
                  const next = Math.min(44, subFontSize + 2);
                  setSubFontSize(next);
                  localStorage.setItem('fe-sub-size', String(next));
                }}
                disabled={subFontSize >= 44}
                title="放大字幕字号"
                className="px-2 py-1 hover:bg-white/15 disabled:opacity-35"
              >
                A+
              </button>
            </div>

            <button
              onClick={() => setShowSubPanel((v) => !v)}
              title="展开/收起右侧字幕台词搜索栏"
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                showSubPanel ? 'bg-blue-600/30 text-blue-300' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              台词 ({subCues.length})
            </button>

            <button
              onClick={() => setShowOsdInfo((v) => !v)}
              title="媒体规格 OSD 信息面板 (Tab)"
              className={`p-1.5 rounded-lg ${showOsdInfo ? 'bg-blue-600/30 text-blue-300' : 'bg-white/10 hover:bg-white/20'}`}
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            {mpvAvailable && (
              <button
                onClick={() => {
                  videoRef.current?.pause();
                  onOpenMpvCinema(asset);
                }}
                title="转交 mpv 影院硬解窗口（支持 MKV / HDR Tone-Mapping / PGS 图形字幕）"
                className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-medium flex items-center gap-1"
              >
                <Film className="w-3.5 h-3.5" />
                mpv 影院硬解
              </button>
            )}
          </div>
        </header>

        {/* Video + Collapsible Subtitle Script Panel */}
        <div className="flex-1 flex min-h-0 relative">
          <div className="flex-1 relative flex items-center justify-center bg-black overflow-hidden">
            {videoError ? (
              <div className="max-w-md p-8 rounded-2xl bg-zinc-900/90 border border-white/15 text-center space-y-3">
                <Film className="w-10 h-10 text-purple-400 mx-auto" />
                <div className="text-[14px] font-semibold">浏览器内核不支持该电影编码 / 封装</div>
                <div className="text-[12px] text-zinc-400">
                  请点击使用内置 <strong className="text-purple-300">mpv 影院硬解引擎</strong>（支持 MKV / HEVC 10-bit / HDR / PGS 字幕）。
                </div>
                {mpvAvailable && (
                  <button
                    onClick={() => onOpenMpvCinema(asset)}
                    className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[13px] font-medium inline-flex items-center gap-2"
                  >
                    <Film className="w-4 h-4" />
                    立即用 mpv 影院引擎播放
                  </button>
                )}
              </div>
            ) : (
              <video
                ref={videoRef}
                src={window.eagle.mediaUrl(asset.path)}
                autoPlay={settings.videoAutoPlay}
                onClick={() => {
                  if (!videoRef.current) return;
                  if (videoRef.current.paused) videoRef.current.play().catch(() => {});
                  else videoRef.current.pause();
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setVideoTime(t);
                  if (loopA !== null && loopB !== null && loopB > loopA && t >= loopB) {
                    e.currentTarget.currentTime = loopA;
                  }
                }}
                onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || asset.duration || 0)}
                onPlay={() => setVideoPaused(false)}
                onPause={() => setVideoPaused(true)}
                onError={() => setVideoError(true)}
                className="max-w-full max-h-full w-full h-full object-contain cursor-pointer"
              />
            )}

            {/* PotPlayer-style OSD Technical Info Overlay (Tab) */}
            {showOsdInfo && (
              <div className="absolute top-4 left-4 z-20 p-3.5 rounded-xl bg-black/80 backdrop-blur border border-white/15 text-[11px] font-mono space-y-1 min-w-[260px]">
                <div className="text-blue-300 font-semibold mb-1">[FreeEagle OSD] 媒体信息</div>
                <div>文件: {asset.name}.{asset.ext}</div>
                <div>尺寸: {asset.width} × {asset.height} {asset.fps ? `@ ${asset.fps} fps` : ''}</div>
                <div>视频编码: {asset.video_codec || '未知'} {asset.hdr_type ? `(${asset.hdr_type})` : ''}</div>
                <div>音频编码: {asset.audio_codec || '未知'} · {formatSampleRate(asset.sample_rate) || '--'}</div>
                <div>体积/码率: {formatFileSize(asset.size)} · {asset.bitrate} kbps</div>
                <div>字幕轨: {subTracks.find((t) => t.id === activeSubId)?.label || '未开启'}</div>
              </div>
            )}

            {/* Live Subtitle Overlay */}
            {activeVideoCues.length > 0 && !videoError && (
              <div className="pointer-events-none absolute bottom-6 inset-x-8 flex flex-col items-center gap-1.5 z-10">
                {activeVideoCues.map((cue, i) => (
                  <div
                    key={`${cue.time}-${i}`}
                    style={{ fontSize: `${subFontSize}px` }}
                    className="px-4 py-1.5 rounded-lg bg-black/68 backdrop-blur-xs text-white font-medium text-center leading-snug whitespace-pre-line shadow-2xl border border-white/10 max-w-4xl"
                  >
                    {cue.text}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Subtitle Search & Jump Panel */}
          {showSubPanel && (
            <aside className="w-80 border-l border-white/10 bg-[#111318] flex flex-col shrink-0">
              <div className="p-3 border-b border-white/10 space-y-2">
                <div className="flex items-center justify-between text-[12px] font-medium">
                  <span>台词时间轴检索</span>
                  {loadingSub && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />}
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 opacity-45 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={subSearch}
                    onChange={(e) => setSubSearch(e.target.value)}
                    placeholder="搜一句台词秒跳画面..."
                    className="w-full bg-white/10 border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-[12px] focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1 text-[12px]">
                {filteredSubCues.length === 0 ? (
                  <div className="p-6 text-center text-zinc-500 space-y-2">
                    <div>{subCues.length === 0 ? '暂无加载字幕（支持同目录 .srt/.ass 自动加载或直接拖入字幕文件）' : '未找到匹配台词'}</div>
                  </div>
                ) : (
                  filteredSubCues.map((cue, idx) => {
                    const isActive =
                      effectiveVideoTime >= cue.time &&
                      effectiveVideoTime <= (cue.endTime && cue.endTime > cue.time ? cue.endTime : cue.time + 4);
                    return (
                      <button
                        key={`${cue.time}-${idx}`}
                        onClick={() => {
                          if (videoRef.current) {
                            videoRef.current.currentTime = Math.max(0, cue.time - subOffsetMs / 1000);
                            if (videoRef.current.paused) videoRef.current.play().catch(() => {});
                          }
                        }}
                        className={`w-full text-left p-2 rounded-lg transition-colors ${
                          isActive ? 'bg-blue-600/25 border border-blue-500/40 text-blue-200' : 'hover:bg-white/[0.06] text-zinc-300'
                        }`}
                      >
                        <div className="text-[10px] text-zinc-400 tabular-nums mb-0.5">{formatDuration(cue.time)}</div>
                        <div className="leading-snug whitespace-pre-line">{cue.text}</div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          )}
        </div>

        {/* Bottom Cinema Controls */}
        <footer className="border-t border-white/10 bg-black/80 px-5 py-2.5 flex flex-col gap-2 shrink-0">
          {/* Timeline with Sprite Hover Preview */}
          <div className="relative flex items-center gap-3">
            <span className="text-[11px] tabular-nums w-11 text-right text-zinc-300">{formatDuration(videoTime)}</span>
            <div
              className="relative flex-1 h-4 flex items-center cursor-pointer group"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setVideoHoverRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
              }}
              onMouseLeave={() => setVideoHoverRatio(null)}
              onClick={(e) => {
                if (!videoRef.current || !videoDuration) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                videoRef.current.currentTime = ratio * videoDuration;
              }}
            >
              {videoHoverRatio !== null && spritePreviewUrl && (
                <div
                  className="pointer-events-none absolute bottom-6 -translate-x-1/2 rounded-lg overflow-hidden border border-white/25 shadow-2xl bg-black z-30"
                  style={{ left: `${videoHoverRatio * 100}%`, width: 160, height: 90 }}
                >
                  <div
                    className="w-full h-full bg-no-repeat"
                    style={{
                      backgroundImage: `url("${spritePreviewUrl}")`,
                      backgroundSize: '600% 100%',
                      backgroundPosition: `${Math.min(5, Math.floor(videoHoverRatio * 6)) * 20}% 0%`,
                    }}
                  />
                  <div className="absolute bottom-1 right-1 px-1.5 rounded bg-black/75 text-[10px] tabular-nums">
                    {formatDuration(videoHoverRatio * videoDuration)}
                  </div>
                </div>
              )}

              <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-blue-500"
                  style={{ width: `${videoDuration > 0 ? Math.min(100, (videoTime / videoDuration) * 100) : 0}%` }}
                />
              </div>
            </div>
            <span className="text-[11px] tabular-nums w-11 text-zinc-400">{formatDuration(videoDuration)}</span>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button onClick={onPrev} className="p-1.5 rounded-full hover:bg-white/10" title="上一个素材">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  if (!videoRef.current) return;
                  if (videoRef.current.paused) videoRef.current.play().catch(() => {});
                  else videoRef.current.pause();
                }}
                className="w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-500 flex items-center justify-center"
                title="播放 / 暂停 (Space)"
              >
                {videoPaused ? <Play className="w-4 h-4 fill-current ml-0.5" /> : <Pause className="w-4 h-4 fill-current" />}
              </button>
              <button onClick={onNext} className="p-1.5 rounded-full hover:bg-white/10" title="下一个素材">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              {[0.5, 1, 1.5, 2].map((r) => (
                <button
                  key={r}
                  onClick={() => setVideoSpeed(r)}
                  className={`px-2 py-0.5 rounded ${videoSpeed === r ? 'bg-blue-600 text-white' : 'bg-white/10 text-zinc-300'}`}
                >
                  {r}x
                </button>
              ))}
              <button
                title="上一帧 (,)"
                onClick={() => {
                  if (!videoRef.current) return;
                  videoRef.current.pause();
                  videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 1 / 30);
                }}
                className="p-1.5 rounded bg-white/10 hover:bg-white/20"
              >
                <StepBack className="w-3.5 h-3.5" />
              </button>
              <button
                title="下一帧 (.)"
                onClick={() => {
                  if (!videoRef.current) return;
                  videoRef.current.pause();
                  videoRef.current.currentTime += 1 / 30;
                }}
                className="p-1.5 rounded bg-white/10 hover:bg-white/20"
              >
                <StepForward className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  if (!videoRef.current) return;
                  const t = videoRef.current.currentTime;
                  if (loopA === null) {
                    setLoopA(t);
                    onToast(`已设循环起点 A: ${formatDuration(t)}`);
                  } else if (loopB === null) {
                    setLoopB(t);
                    onToast(`A-B 循环开启 (${formatDuration(loopA)} - ${formatDuration(t)})`);
                  } else {
                    setLoopA(null);
                    setLoopB(null);
                    onToast('已清除 A-B 循环');
                  }
                }}
                className={`px-2 py-1 rounded flex items-center gap-1 ${
                  loopA !== null ? 'bg-amber-500/30 text-amber-300' : 'bg-white/10 text-zinc-300'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                {loopA === null ? 'A-B' : loopB === null ? '设B点' : '循环中'}
              </button>
              <button onClick={captureVideoFrame} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 flex items-center gap-1">
                <Camera className="w-3.5 h-3.5" />
                截图
              </button>

              <div className="flex items-center gap-1 pl-2">
                <button onClick={() => onMutedChange(!muted)}>
                  {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={muted ? 0 : Math.min(100, volume)}
                  onChange={(e) => {
                    onMutedChange(false);
                    onVolumeChange(parseInt(e.target.value, 10));
                  }}
                  className="w-20 accent-blue-500 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // RENDER MUSIC / AUDIO IMMERSIVE LYRICS VIEW
  // =========================================================================
  return (
    <div className="fixed inset-0 h-screen w-screen z-40 bg-[#080a10] text-white flex flex-col overflow-hidden select-none">
      {/* Animated Aurora Blurred Cover Backdrop + Floating Light Orbs */}
      {coverSrc ? (
        <div
          className="pointer-events-none absolute inset-0 opacity-42 blur-3xl transition-opacity duration-700 fe-aurora-drift"
          style={{
            backgroundImage: `url("${coverSrc}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
      ) : (
        <div
          className="pointer-events-none absolute inset-0 fe-aurora-drift"
          style={{
            background: `radial-gradient(circle at 24% 35%, ${karaokeTheme.orbA}, transparent 54%), radial-gradient(circle at 76% 65%, ${karaokeTheme.orbB}, transparent 56%)`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
      )}
      <div
        className="pointer-events-none absolute -top-24 -left-24 w-[520px] h-[520px] rounded-full blur-3xl mix-blend-screen fe-orb-float-a"
        style={{
          background: `radial-gradient(circle, ${karaokeTheme.orbA}, transparent 68%)`,
          animationPlayState: isPlaying ? 'running' : 'paused',
        }}
      />
      <div
        className="pointer-events-none absolute -bottom-24 -right-24 w-[560px] h-[560px] rounded-full blur-3xl mix-blend-screen fe-orb-float-b"
        style={{
          background: `radial-gradient(circle, ${karaokeTheme.orbB}, transparent 68%)`,
          animationPlayState: isPlaying ? 'running' : 'paused',
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/48 via-black/38 to-black/82" />

      {/* Top Header (padded right of macOS traffic lights) */}
      <header className="relative z-30 h-12 pl-[88px] pr-5 flex items-center justify-between border-b border-white/10 shrink-0 drag-region">
        <div className="flex items-center gap-2 no-drag">
          <button
            onClick={onClose}
            title="收起沉浸播放页 (Esc / L)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[12px] backdrop-blur transition-colors"
          >
            <ChevronDown className="w-4 h-4" />
            返回素材库
          </button>
          {onMinimizeToTray && (
            <button
              onClick={onMinimizeToTray}
              title="收起到顶部状态栏（后台继续播放）"
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 backdrop-blur transition-colors"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
          )}
          {lyricsData?.source && lyricsData.source !== 'none' && (
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/10 text-zinc-300">
              歌词来源：{lyricsData.source === 'local' ? '本地 LRC' : lyricsData.source === 'embedded' ? '音频内嵌' : lyricsData.source === 'lrclib' ? 'LRCLIB' : '网易云音乐'}
            </span>
          )}
        </div>

        {/* Lyric Toolbar */}
        <div className="flex items-center gap-1.5 text-[11px] relative no-drag">
          <button
            onClick={() => {
              setShowLyricSearch((v) => !v);
              if (!showLyricSearch && candidates.length === 0) {
                setSearchQuery(`${lyricsData?.title || asset.name} ${lyricsData?.artist || ''}`.trim());
              }
            }}
            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 border transition-colors ${
              showLyricSearch ? 'bg-blue-600/30 border-blue-500/50 text-blue-200' : 'bg-white/10 border-white/10 hover:bg-white/20'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            换歌词 / 匹配
          </button>

          <button
            onClick={async () => {
              setLoadingLyrics(true);
              const fresh = await window.eagle.getLyrics(asset.id, true);
              setLyricsData(fresh);
              setLoadingLyrics(false);
              onToast('已重新在线匹配歌词');
            }}
            title="重新联网匹配歌词"
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLyrics ? 'animate-spin' : ''}`} />
          </button>

          <div className="flex items-center gap-0.5 bg-white/10 rounded-lg px-1.5 py-1">
            <button onClick={() => adjustLyricOffset(-200)} className="px-1.5 hover:bg-white/10 rounded" title="歌词提前 0.2s">
              -0.2s
            </button>
            <button onClick={() => adjustLyricOffset(0)} className="px-1.5 text-zinc-200 tabular-nums" title="点击归零偏移">
              {(lyricsData?.offsetMs || 0) === 0
                ? '校准'
                : `${(lyricsData?.offsetMs || 0) > 0 ? '+' : ''}${((lyricsData?.offsetMs || 0) / 1000).toFixed(1)}s`}
            </button>
            <button onClick={() => adjustLyricOffset(200)} className="px-1.5 hover:bg-white/10 rounded" title="歌词延后 0.2s">
              +0.2s
            </button>
          </div>

          <button
            onClick={async () => {
              const res = await window.eagle.importLyricsDialog(asset.id);
              if (res) {
                setLyricsData(res);
                onToast('已导入本地歌词文件');
              }
            }}
            className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1"
            title="从本地导入 .lrc / .srt / .txt 歌词"
          >
            <Upload className="w-3.5 h-3.5" />
            导入
          </button>

          <button
            onClick={async () => {
              const res = await window.eagle.exportLyricsLrc(asset.id);
              if (res.saved) onToast(`已保存 .lrc 至源文件同目录`);
              else onToast('暂无可导出的歌词文本');
            }}
            className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1"
            title="将当前歌词保存为源文件同目录 .lrc"
          >
            <Download className="w-3.5 h-3.5" />
            导出
          </button>

          <button
            onClick={toggleInstrumental}
            className={`px-2 py-1.5 rounded-lg flex items-center gap-1 ${
              lyricsData?.instrumental ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            纯音乐
          </button>

          {/* Font Family Selector */}
          <select
            value={lyricFontId}
            onChange={(e) => {
              const next = e.target.value as LyricFontId;
              setLyricFontId(next);
              localStorage.setItem('fe-lyric-font', next);
            }}
            title="切换卡拉 OK 歌词字体风格"
            className="bg-white/10 hover:bg-white/15 border border-white/10 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer"
          >
            {(Object.values(LYRIC_FONT_PRESETS) as Array<(typeof LYRIC_FONT_PRESETS)[LyricFontId]>).map((f) => (
              <option key={f.id} value={f.id} className="bg-zinc-900 text-white">
                字体: {f.label}
              </option>
            ))}
          </select>

          {/* Karaoke Theme Color Dots */}
          <div className="flex items-center gap-1 bg-white/10 border border-white/10 rounded-lg px-2 py-1.5" title={`卡拉OK流光配色：${karaokeTheme.label}`}>
            {(Object.values(KARAOKE_THEMES) as Array<(typeof KARAOKE_THEMES)[KaraokeThemeId]>).map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setKaraokeThemeId(t.id);
                  localStorage.setItem('fe-lyric-theme', t.id);
                }}
                title={t.label}
                className={`w-3.5 h-3.5 rounded-full transition-transform ${
                  karaokeThemeId === t.id ? 'scale-125 ring-2 ring-white/85' : 'opacity-65 hover:opacity-100 hover:scale-110'
                }`}
                style={{ backgroundColor: t.dot }}
              />
            ))}
          </div>

          <div className="flex items-center bg-white/10 rounded-lg overflow-hidden border border-white/10">
            <button
              onClick={() => {
                const next = Math.max(14, lyricFontSize - 2);
                setLyricFontSize(next);
                localStorage.setItem('fe-lyric-size', String(next));
              }}
              disabled={lyricFontSize <= 14}
              className="px-2 py-1.5 hover:bg-white/15 disabled:opacity-35"
              title="缩小歌词文字"
            >
              A-
            </button>
            <button
              onClick={() => {
                setLyricFontSize(22);
                localStorage.setItem('fe-lyric-size', '22');
              }}
              className="px-1.5 py-1.5 text-zinc-300 tabular-nums border-x border-white/10 hover:bg-white/10"
              title="点击恢复默认歌词字号 (22px)"
            >
              {lyricFontSize}
            </button>
            <button
              onClick={() => {
                const next = Math.min(38, lyricFontSize + 2);
                setLyricFontSize(next);
                localStorage.setItem('fe-lyric-size', String(next));
              }}
              disabled={lyricFontSize >= 38}
              className="px-2 py-1.5 hover:bg-white/15 disabled:opacity-35"
              title="放大歌词文字"
            >
              A+
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Stage */}
      <div className="relative z-10 flex-1 flex min-h-0 overflow-hidden px-8 lg:px-14 py-6 gap-10">
        {/* Left: Vinyl + Album Art + Beat Halo + Track Meta + Live EQ + Hi-Res Chain */}
        <div key={asset.id} className="w-[38%] max-w-[420px] flex flex-col justify-center gap-4 shrink-0 fe-stage-enter">
          <div className="relative w-64 h-64 lg:w-72 lg:h-72 mx-auto flex items-center justify-center">
            {/* Beat-reactive glowing halo */}
            <div
              className="pointer-events-none absolute -inset-4 rounded-full blur-2xl transition-transform duration-150"
              style={{
                background: `radial-gradient(circle, ${karaokeTheme.orbA}, ${karaokeTheme.orbB} 55%, transparent 72%)`,
                transform: `scale(${isPlaying ? 0.92 + liveEnergy * 0.26 : 0.85})`,
                opacity: isPlaying ? 0.6 + liveEnergy * 0.38 : 0.25,
              }}
            />

            {/* Peeking Spinning Vinyl Record */}
            <div
              className={`pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 w-56 h-56 lg:w-64 lg:h-64 rounded-full shadow-2xl transition-transform duration-700 ease-out ${
                isPlaying ? 'translate-x-10' : 'translate-x-2'
              }`}
              style={{
                background:
                  'radial-gradient(circle, #181a20 0%, #090a0d 32%, #1d2028 33%, #0b0c10 48%, #1a1d24 49%, #08090c 66%, #16181f 67%, #050608 100%)',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div
                className="w-full h-full rounded-full flex items-center justify-center fe-vinyl-spin"
                style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
              >
                <div
                  className="w-16 h-16 rounded-full border-4 border-white/20 flex items-center justify-center overflow-hidden shadow-inner"
                  style={{ background: `linear-gradient(135deg, ${karaokeTheme.waveStart}, ${karaokeTheme.waveEnd})` }}
                >
                  {coverSrc ? (
                    <img src={coverSrc} alt="" className="w-full h-full object-cover opacity-85" />
                  ) : (
                    <Disc3 className="w-7 h-7 text-black/55" />
                  )}
                  <div className="absolute w-3 h-3 rounded-full bg-[#080a10] border border-white/30" />
                </div>
              </div>
            </div>

            {/* Album Cover Card */}
            <div className="relative z-10 w-60 h-60 lg:w-68 lg:h-68 rounded-3xl overflow-hidden border border-white/20 shadow-[0_28px_70px_rgba(0,0,0,0.72)] bg-white/[0.05] flex items-center justify-center transition-transform duration-500">
              {coverSrc ? (
                <img src={coverSrc} alt={asset.name} className="w-full h-full object-cover" />
              ) : (
                <div className="flex flex-col items-center gap-3 text-white/45">
                  <Disc3
                    className={`w-24 h-24 ${isPlaying ? 'fe-vinyl-spin' : ''}`}
                    style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                  />
                  <span className="text-[11px] uppercase tracking-widest">{asset.ext}</span>
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/10" />
            </div>
          </div>

          <div className="text-center space-y-1.5 pt-1">
            <h1
              className="text-[22px] leading-tight line-clamp-2"
              style={{ fontFamily: lyricFont.fontFamily, fontWeight: lyricFont.fontWeight }}
              title={asset.name}
            >
              {lyricsData?.title || asset.name}
            </h1>
            <div className="text-[13px] text-zinc-300 truncate">
              {lyricsData?.artist ? `${lyricsData.artist}${lyricsData.album ? ` · ${lyricsData.album}` : ''}` : asset.folder_name}
            </div>

            {/* Live 16-bar Equalizer Spectrum */}
            <div className="flex items-end justify-center gap-1 h-5 pt-1" aria-hidden="true">
              {eqBars.map((val, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full transition-all duration-75"
                  style={{
                    height: `${Math.round(val * 18)}px`,
                    background: `linear-gradient(to top, ${karaokeTheme.waveStart}, ${karaokeTheme.waveEnd})`,
                    opacity: isPlaying ? 0.45 + val * 0.55 : 0.22,
                  }}
                />
              ))}
            </div>

            <div className="flex items-center justify-center gap-3 pt-1">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button key={s} onClick={() => onRate(asset, asset.rating === s ? 0 : s)} className="p-0.5">
                    <Star className={`w-4 h-4 ${s <= asset.rating ? 'text-amber-400 fill-amber-400' : 'text-white/25 hover:text-white/70'}`} />
                  </button>
                ))}
              </div>
              <button
                onClick={() => onToggleFavorite(asset)}
                className={`px-2.5 py-0.5 rounded-full text-[11px] border flex items-center gap-1 ${
                  asset.is_favorite ? 'bg-rose-500/20 border-rose-500/40 text-rose-300' : 'border-white/15 text-zinc-300'
                }`}
              >
                <Heart className={`w-3 h-3 ${asset.is_favorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                {asset.is_favorite ? '已收藏' : '收藏'}
              </button>
              <button
                onClick={() => window.eagle.showInFinder(asset.path)}
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-300"
                title="在 Finder 中显示"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Hi-Res Signal Chain Card */}
          <div className="rounded-2xl bg-white/[0.06] backdrop-blur border border-white/10 p-3.5 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-zinc-400 flex items-center gap-1.5">
                <Headphones className="w-3.5 h-3.5 text-blue-400" />
                音质与输出链路
              </span>
              <div className="flex items-center gap-1">
                {isHiResAudio(asset) && (
                  <span className="px-1.5 py-0.2 rounded bg-amber-500/25 text-amber-300 font-bold text-[10px]">
                    Hi-Res
                  </span>
                )}
                {isLosslessAudio(asset) && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">无损</span>
                )}
              </div>
            </div>
            <div className="text-zinc-200 font-medium truncate">
              {specSummary || asset.ext.toUpperCase()}
              {asset.bitrate ? ` · ${asset.bitrate} kbps` : ''}
              {asset.channels ? ` · ${formatChannels(asset.channels, asset.channel_layout)}` : ''}
            </div>
            <div className="text-zinc-400 truncate flex items-center justify-between">
              <span className="truncate">端口: {currentDeviceLabel}</span>
              <span className="shrink-0 ml-2 text-blue-300">
                {activeBackend === 'mpv' ? (settings.audioExclusive ? 'MPV 独占直通' : 'MPV 高解析') : 'Web 音频'}
                {isMpvActive && mpvState?.outputParams?.samplerate
                  ? ` (${formatSampleRate(mpvState.outputParams.samplerate)})`
                  : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Synced Karaoke Lyrics Stage */}
        <div
          ref={lyricContainerRef}
          onWheel={handleLyricsWheel}
          className="relative flex-1 min-h-0 overflow-y-auto no-scrollbar py-[24vh] px-4 space-y-4 fe-lyric-mask"
        >
          {loadingLyrics ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-400">
              <Loader2 className="w-7 h-7 animate-spin text-blue-400" />
              <div className="text-[13px]">正在读取本地与联网匹配歌词...</div>
            </div>
          ) : lyricsData?.instrumental ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-400">
              <Sparkles className="w-10 h-10 text-amber-400/70" />
              <div className="text-[18px] font-semibold text-zinc-200">纯音乐，请欣赏</div>
              <div className="text-[12px]">如这首歌有人声歌词，可点击右上角「纯音乐」取消或点「换歌词」搜索</div>
            </div>
          ) : !lyricsData || lyricsData.lines.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-400 text-center">
              <Music className="w-10 h-10 opacity-40" />
              <div className="text-[16px] font-medium text-zinc-200">暂无匹配到歌词</div>
              <div className="text-[12px] max-w-md">
                若曲名为编号或素材代号（如 {asset.name}），可点击右上角「换歌词 / 匹配」手动输入歌名搜索，或直接导入本地 `.lrc` 文件。
              </div>
              <button
                onClick={() => setShowLyricSearch(true)}
                className="mt-1 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[12px]"
              >
                搜索候选歌词
              </button>
            </div>
          ) : (
            <>
              {/* Intro Breathing Dots before first lyric line */}
              {lyricsData.synced &&
                lyricsData.lines.length > 0 &&
                activeLyricIndex < 0 &&
                lyricsData.lines[0].time > 2.2 && (
                  <div className="flex items-center gap-2.5 px-5 py-2">
                    {[0, 1, 2].map((dot) => (
                      <span
                        key={dot}
                        className="w-2.5 h-2.5 rounded-full"
                        style={{
                          backgroundColor: karaokeTheme.dot,
                          boxShadow: `0 0 12px ${karaokeTheme.glowColor}`,
                          animation: 'fe-dot-pulse 1.3s ease-in-out infinite',
                          animationDelay: `${dot * 0.22}s`,
                          animationPlayState: isPlaying ? 'running' : 'paused',
                        }}
                      />
                    ))}
                  </div>
                )}

              {lyricsData.lines.map((line, idx) => {
                const isCurrent = lyricsData.synced ? idx === activeLyricIndex : false;
                const isPassed = lyricsData.synced ? idx < activeLyricIndex : false;
                const dist = activeLyricIndex >= 0 ? Math.abs(idx - activeLyricIndex) : 0;
                const nextLine = idx + 1 < lyricsData.lines.length ? lyricsData.lines[idx + 1] : null;
                const lineEnd = nextLine
                  ? Math.min(nextLine.time, line.time + 12)
                  : Math.min(audioDuration > line.time ? audioDuration : line.time + 5, line.time + 5);
                const lineDur = Math.max(0.45, lineEnd - line.time);
                const lineProgress = isCurrent
                  ? Math.max(0, Math.min(1, (effectiveAudioTime - line.time) / lineDur))
                  : 0;
                const hasInterludeAfter =
                  isCurrent && nextLine && nextLine.time - line.time > 10 && lineProgress > 0.92;
                const tokens = tokenizedLines[idx] || [];

                const dofClass =
                  !lyricsData.synced || userScrollingLyrics || isCurrent
                    ? 'opacity-100 blur-none'
                    : dist === 1
                    ? 'opacity-70 blur-none hover:opacity-95'
                    : dist === 2
                    ? 'opacity-42 blur-[0.5px] hover:opacity-90 hover:blur-none'
                    : 'opacity-26 blur-[1.15px] hover:opacity-85 hover:blur-none';

                return (
                  <React.Fragment key={`${line.time}-${idx}`}>
                    <div
                      ref={(el) => {
                        lyricLineRefs.current[idx] = el;
                      }}
                      onClick={() => {
                        if (!lyricsData.synced) return;
                        setUserScrollingLyrics(false);
                        const targetTime = Math.max(0, line.time - (lyricsData.offsetMs || 0) / 1000);
                        onSeekAudio(targetTime);
                        if (!isPlaying) onTogglePlay();
                      }}
                      style={
                        isCurrent
                          ? {
                              borderColor: karaokeTheme.cardBorder,
                              boxShadow: karaokeTheme.cardGlow,
                            }
                          : undefined
                      }
                      className={`group relative overflow-hidden flex items-start justify-between gap-4 px-5 py-3 rounded-2xl border transition-all duration-400 ${
                        lyricsData.synced ? 'cursor-pointer hover:bg-white/[0.06]' : ''
                      } ${
                        isCurrent
                          ? 'bg-white/[0.09] backdrop-blur-md scale-[1.02]'
                          : `border-transparent ${dofClass}`
                      }`}
                    >
                      {/* Subtle shimmering progress sweep along active card bottom */}
                      {isCurrent && (
                        <div
                          className="pointer-events-none absolute bottom-0 left-0 h-[2px] rounded-full transition-all duration-75"
                          style={{
                            width: `${Math.round(lineProgress * 100)}%`,
                            background: `linear-gradient(90deg, ${karaokeTheme.waveStart}, ${karaokeTheme.waveEnd})`,
                            boxShadow: `0 0 10px ${karaokeTheme.glowColor}`,
                          }}
                        />
                      )}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div
                          style={{
                            fontSize: `${isCurrent ? lyricFontSize + 5 : lyricFontSize}px`,
                            fontFamily: lyricFont.fontFamily,
                            fontWeight: lyricFont.fontWeight,
                            letterSpacing: lyricFont.letterSpacing,
                          }}
                          className="leading-snug transition-all duration-300"
                        >
                          {isCurrent ? (
                            tokens.map((tk, tIdx) => {
                              if (tk.isSpace) {
                                return (
                                  <span key={tIdx} className="whitespace-pre-wrap">
                                    {tk.text}
                                  </span>
                                );
                              }
                              const span = Math.max(0.01, tk.end - tk.start);
                              const tkProg = Math.max(0, Math.min(1, (lineProgress - tk.start) / span));
                              const isSweeping = tkProg > 0 && tkProg < 1;
                              const isSung = tkProg >= 1;
                              const pct = Math.round(tkProg * 100);
                              return (
                                <span
                                  key={tIdx}
                                  className="fe-karaoke-token"
                                  style={
                                    isSung
                                      ? {
                                          color: '#ffffff',
                                          textShadow: karaokeTheme.sungShadow,
                                          transform: 'translateY(-1px)',
                                        }
                                      : isSweeping
                                      ? {
                                          backgroundImage: `linear-gradient(90deg, ${karaokeTheme.sweepStart} 0%, ${karaokeTheme.sweepMid} ${pct}%, ${karaokeTheme.sweepEnd} ${Math.min(100, pct + 4)}%, rgba(255,255,255,0.34) ${Math.min(100, pct + 14)}%)`,
                                          WebkitBackgroundClip: 'text',
                                          WebkitTextFillColor: 'transparent',
                                          transform: 'translateY(-3px) scale(1.08)',
                                          filter: `drop-shadow(0 0 10px ${karaokeTheme.glowColor})`,
                                        }
                                      : {
                                          color: 'rgba(255, 255, 255, 0.34)',
                                        }
                                  }
                                >
                                  {tk.text}
                                </span>
                              );
                            })
                          ) : (
                            <span
                              className={
                                isPassed
                                  ? 'text-white/45'
                                  : lyricsData.synced
                                  ? 'text-white/62 group-hover:text-white/90'
                                  : 'text-white/88'
                              }
                            >
                              {line.text}
                            </span>
                          )}
                        </div>
                        {line.translation && (
                          <div
                            style={{
                              fontSize: `${Math.max(13, lyricFontSize - 6)}px`,
                              color: isCurrent ? karaokeTheme.translationColor : undefined,
                            }}
                            className={`leading-snug transition-colors ${isCurrent ? 'font-medium' : 'text-white/45'}`}
                          >
                            {line.translation}
                          </div>
                        )}
                      </div>

                      {lyricsData.synced && (
                        <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 pt-1">
                          <span className="text-[10px] text-zinc-400 tabular-nums">{formatDuration(line.time)}</span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextMarkers: AssetMarker[] = [
                                ...markers,
                                {
                                  id: `${Date.now()}`,
                                  time: Number(line.time.toFixed(1)),
                                  label: line.text.slice(0, 14),
                                },
                              ].sort((a, b) => a.time - b.time);
                              onUpdateMarkers(asset.id, nextMarkers);
                              onToast(`已将「${line.text.slice(0, 12)}」设为剪辑 Marker`);
                            }}
                            title="将该句歌词时间点添加到波形剪辑 Marker"
                            className="p-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/35"
                          >
                            <Flag className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {hasInterludeAfter && (
                      <div className="flex items-center gap-2.5 px-5 py-1.5">
                        {[0, 1, 2].map((dot) => (
                          <span
                            key={dot}
                            className="w-2 h-2 rounded-full"
                            style={{
                              backgroundColor: karaokeTheme.dot,
                              boxShadow: `0 0 10px ${karaokeTheme.glowColor}`,
                              animation: 'fe-dot-pulse 1.3s ease-in-out infinite',
                              animationDelay: `${dot * 0.22}s`,
                              animationPlayState: isPlaying ? 'running' : 'paused',
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* Bottom Interactive Waveform & Controls */}
      <footer className="relative z-10 border-t border-white/10 bg-black/55 backdrop-blur-xl px-6 py-3 flex flex-col gap-2 shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-[11px] tabular-nums w-11 text-right text-zinc-300">{formatDuration(displayAudioTime)}</span>
          <div ref={waveContainerRef} className="relative flex-1 h-11 overflow-hidden">
            <canvas
              ref={waveCanvasRef}
              onMouseDown={(e) => {
                setIsScrubbingAudio(true);
                seekAudioByClientX(e.clientX, e.currentTarget, !isPlaying);
              }}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoverRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
              }}
              onMouseLeave={() => setHoverRatio(null)}
              className="absolute inset-0 w-full h-full block cursor-pointer"
            />
          </div>
          <span className="text-[11px] tabular-nums w-11 text-zinc-400">{formatDuration(audioDuration)}</span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[11px]">
            <button
              onClick={onToggleChorusPreview}
              className={`px-2.5 py-1 rounded-lg border flex items-center gap-1 ${
                chorusPreview ? 'bg-amber-500/25 border-amber-500/40 text-amber-300' : 'border-white/15 text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              高潮起播
            </button>
            <button
              onClick={() => onLoopChange(!loop)}
              className={`px-2.5 py-1 rounded-lg border flex items-center gap-1 ${
                loop ? 'bg-blue-600/25 border-blue-500/40 text-blue-300' : 'border-white/15 text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              循环
            </button>
          </div>

          <div className="flex items-center gap-3">
            <button onClick={onPrev} className="p-2 rounded-full hover:bg-white/10" title="上一首 (↑)">
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              onClick={onTogglePlay}
              className="w-11 h-11 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shadow-lg shadow-blue-600/30"
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>
            <button onClick={onNext} className="p-2 rounded-full hover:bg-white/10" title="下一首 (↓)">
              <SkipForward className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            {mpvAvailable && (
              <button
                onClick={() => onUpdateSettings({ audioExclusive: !settings.audioExclusive })}
                className={`px-2 py-1 rounded-lg border ${
                  settings.audioExclusive
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                    : 'border-white/15 text-zinc-300 hover:bg-white/10'
                }`}
              >
                {settings.audioExclusive ? '独占直通 ON' : '独占直通'}
              </button>
            )}
            <select
              value={speed}
              onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
              className="bg-white/10 border border-white/15 rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                <option key={r} value={r} className="bg-zinc-900">
                  {r}x
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 pl-1" title={`音量: ${muted ? 0 : volume}%`}>
              <button onClick={() => onMutedChange(!muted)}>
                {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={activeBackend === 'mpv' ? 200 : 100}
                step={2}
                value={muted ? 0 : Math.min(activeBackend === 'mpv' ? 200 : 100, volume)}
                onChange={(e) => {
                  onMutedChange(false);
                  onVolumeChange(parseInt(e.target.value, 10));
                }}
                className="w-20 accent-blue-500 cursor-pointer"
              />
            </div>
          </div>
        </div>
      </footer>

      {/* Lyric Candidate Search Modal Popover (top-most portal layer outside header drag-region) */}
      {showLyricSearch && (
        <>
          <div className="fixed inset-0 z-40 no-drag" onClick={() => setShowLyricSearch(false)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="fixed top-14 right-5 z-50 w-[440px] max-h-[70vh] flex flex-col rounded-2xl bg-[#161922]/98 backdrop-blur-xl border border-white/15 shadow-2xl p-4 no-drag select-text"
          >
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-[13px] font-semibold">搜索并切换歌词候选（LRCLIB + 网易云）</span>
              <button
                type="button"
                onClick={() => setShowLyricSearch(false)}
                className="p-1 hover:bg-white/10 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSearchCandidates} className="flex gap-2 mb-3">
              <input
                ref={lyricSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="输入 歌名 歌手..."
                className="flex-1 bg-white/10 border border-white/15 rounded-lg px-3 py-1.5 text-[12px] text-white placeholder:text-zinc-400 focus:outline-none focus:border-blue-500 select-text no-drag"
              />
              <button
                type="submit"
                disabled={searchingCands}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-[12px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
              >
                {searchingCands ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                搜索
              </button>
            </form>
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
              {candidates.length === 0 ? (
                <div className="py-8 text-center text-[12px] text-zinc-400">输入歌名与歌手，点击「搜索」获取候选歌词</div>
              ) : (
                candidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => applyCandidate(c)}
                    className="w-full text-left p-2.5 rounded-xl bg-white/[0.04] hover:bg-blue-600/20 border border-white/10 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[12px] truncate">{c.title}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 shrink-0 uppercase">
                        {c.source}
                        {c.synced ? ' · 同步' : ''}
                        {c.hasTranslation ? ' · 译文' : ''}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {c.artist || '未知歌手'}
                      {c.album ? ` · ${c.album}` : ''}
                      {c.duration ? ` · ${formatDuration(c.duration)}` : ''}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
