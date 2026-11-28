import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  ChevronUp,
  Flag,
  Flame,
  Headphones,
  Music,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  SkipBack,
  SkipForward,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, Asset, AssetMarker, AudioOutputDevice, MpvAudioState } from '../types';
import {
  computeWaveformPeaks,
  formatAudioSpecShort,
  formatDuration,
  formatSampleRate,
  isHiResAudio,
} from '../utils/format';

interface WaveformPlayerProps {
  asset: Asset | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onStop?: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  activeBackend: 'html5' | 'mpv';
  mpvState: MpvAudioState | null;
  mpvAvailable: boolean;
  mpvAudioDevices: AudioOutputDevice[];
  webAudioDevices: AudioOutputDevice[];
  settings: AppSettings;
  volume: number; // 0..200 (100 = normal)
  muted: boolean;
  loop: boolean;
  speed: number;
  chorusPreview: boolean;
  chorusMode?: 'auto' | '20' | '30' | '40';
  onTrackEnded?: 'next' | 'loop' | 'stop';
  onToggleChorusPreview: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (vol0to200: number) => void;
  onMutedChange: (muted: boolean) => void;
  onLoopChange: (loop: boolean) => void;
  onSpeedChange: (speed: number) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshAudioDevices: () => void;
  onOpenImmersive?: () => void;
  onWaveformComputed: (assetId: number, peaksJson: string, duration: number) => void;
  onUpdateMarkers: (assetId: number, markers: AssetMarker[]) => void;
}

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  asset,
  isPlaying,
  onTogglePlay,
  onNext,
  onPrev,
  onStop,
  audioRef,
  activeBackend,
  mpvState,
  mpvAvailable,
  mpvAudioDevices,
  webAudioDevices,
  settings,
  volume,
  muted,
  loop,
  speed,
  chorusPreview,
  chorusMode = 'auto',
  onTrackEnded = 'next',
  onToggleChorusPreview,
  onSeek,
  onVolumeChange,
  onMutedChange,
  onLoopChange,
  onSpeedChange,
  onUpdateSettings,
  onRefreshAudioDevices,
  onOpenImmersive,
  onWaveformComputed,
  onUpdateMarkers,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [htmlCurrentTime, setHtmlCurrentTime] = useState(0);
  const [htmlDuration, setHtmlDuration] = useState(0);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);

  const isMpvActiveForAsset = activeBackend === 'mpv' && mpvState?.assetId === asset?.id;
  const currentTime = isMpvActiveForAsset ? mpvState?.currentTime || 0 : htmlCurrentTime;
  const duration =
    isMpvActiveForAsset && (mpvState?.duration || 0) > 0
      ? mpvState!.duration
      : htmlDuration || asset?.duration || 0;

  const climaxRatio = useMemo(() => {
    if (chorusMode === '20') return 0.2;
    if (chorusMode === '30') return 0.3;
    if (chorusMode === '40') return 0.4;
    if (peaks.length < 20) return 0.3;
    const startIdx = Math.floor(peaks.length * 0.18);
    const endIdx = Math.floor(peaks.length * 0.8);
    let bestIdx = Math.floor(peaks.length * 0.3);
    let bestEnergy = -1;
    for (let i = startIdx; i < endIdx - 4; i++) {
      const energy = peaks[i] + peaks[i + 1] + peaks[i + 2] + peaks[i + 3];
      if (energy > bestEnergy) {
        bestEnergy = energy;
        bestIdx = i;
      }
    }
    return bestIdx / peaks.length;
  }, [peaks, chorusMode]);

  const markers: AssetMarker[] = useMemo(() => {
    if (!asset?.markers_json) return [];
    try {
      return JSON.parse(asset.markers_json);
    } catch {
      return [];
    }
  }, [asset?.markers_json]);

  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = muted ? 0 : Math.min(1, volume / 100);
    audioRef.current.loop = loop || onTrackEnded === 'loop';
    audioRef.current.playbackRate = speed;
  }, [volume, muted, loop, speed, onTrackEnded, audioRef]);

  useEffect(() => {
    const el = waveContainerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!asset || (asset.media_type !== 'music' && asset.media_type !== 'sfx')) {
      setPeaks([]);
      setHtmlCurrentTime(0);
      setHtmlDuration(0);
      return;
    }

    setHtmlDuration(asset.duration || 0);
    setHtmlCurrentTime(activeBackend === 'html5' && audioRef.current ? audioRef.current.currentTime || 0 : 0);

    if (asset.waveform_json) {
      try {
        const parsed = JSON.parse(asset.waveform_json);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPeaks(parsed);
          return;
        }
      } catch {
        // recompute
      }
    }

    setPeaks(Array.from({ length: 120 }, (_, i) => 0.18 + ((i * 23) % 45) / 100));

    let cancelled = false;
    const controller = new AbortController();
    const url = window.eagle.mediaUrl(asset.path);
    const timer = setTimeout(() => {
      computeWaveformPeaks(url, 120, controller.signal)
        .catch(() => {
          if (cancelled || controller.signal.aborted) return null;
          return window.eagle.extractWaveformFfmpeg(asset.path);
        })
        .then((res) => {
          if (cancelled || !res) return;
          setPeaks(res.peaks);
          if (res.duration > 0) setHtmlDuration(res.duration);
          onWaveformComputed(asset.id, JSON.stringify(res.peaks), res.duration);
        })
        .catch(() => {});
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [asset?.id]);

  // Sync peaks immediately if waveform_json is populated later (e.g. from ImmersivePlayer)
  useEffect(() => {
    if (!asset?.waveform_json) return;
    try {
      const parsed = JSON.parse(asset.waveform_json);
      if (Array.isArray(parsed) && parsed.length > 0) {
        setPeaks(parsed);
      }
    } catch {
      // ignore
    }
  }, [asset?.id, asset?.waveform_json]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => setHtmlCurrentTime(audio.currentTime || 0);
    const onLoaded = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setHtmlDuration(audio.duration);
        if (chorusPreview && audio.currentTime < 1 && activeBackend === 'html5') {
          audio.currentTime = audio.duration * climaxRatio;
        }
      }
    };
    const onEnded = () => {
      if (activeBackend !== 'html5') return;
      if (loop || onTrackEnded === 'loop') return;
      if (onTrackEnded === 'stop') {
        onStop?.();
      } else {
        onNext();
      }
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('ended', onEnded);
    };
  }, [audioRef, chorusPreview, climaxRatio, loop, onTrackEnded, onNext, onStop, activeBackend]);

  // Draw waveform + markers on Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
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

    const raw = peaks.length > 0 ? peaks : Array.from({ length: 120 }, () => 0.15);
    const targetBars = width < 260 ? 60 : width < 420 ? 90 : raw.length;
    const data: number[] =
      targetBars === raw.length
        ? raw
        : Array.from({ length: targetBars }, (_, idx) => {
            const srcIdx = Math.min(raw.length - 1, Math.floor((idx / targetBars) * raw.length));
            return raw[srcIdx];
          });

    const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
    const barCount = data.length;
    const gap = width < 320 ? 1 : 2;
    const barWidth = Math.max(1, (width - gap * (barCount - 1)) / barCount);
    const centerY = height / 2;

    for (let i = 0; i < barCount; i++) {
      const ratio = i / barCount;
      const barH = Math.max(3, data[i] * (height - 8));
      const x = i * (barWidth + gap);
      const y = centerY - barH / 2;

      if (ratio <= progress) {
        ctx.fillStyle = '#3b82f6';
      } else if (hoverRatio !== null && ratio <= hoverRatio) {
        ctx.fillStyle = 'rgba(147, 197, 253, 0.55)';
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
      }

      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, 1.5);
      ctx.fill();
    }

    if (duration > 0 && markers.length > 0) {
      for (const m of markers) {
        const mx = Math.max(2, Math.min(width - 2, (m.time / duration) * width));
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(mx - 1, 0, 2, height);
        ctx.beginPath();
        ctx.arc(mx, 4, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (hoverRatio !== null) {
      const hx = hoverRatio * width;
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(hx, 0, 1, height);
    }
  }, [peaks, currentTime, duration, hoverRatio, markers, containerWidth]);

  const seekByClientX = (clientX: number, targetEl: HTMLCanvasElement, autoPlay = false) => {
    if (!duration) return;
    const rect = targetEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    if (activeBackend === 'html5') {
      setHtmlCurrentTime(nextTime);
    }
    onSeek(nextTime);
    if (autoPlay && !isPlaying) {
      onTogglePlay();
    }
  };

  useEffect(() => {
    if (!isScrubbing) return;
    const onWinMove = (e: MouseEvent) => {
      if (canvasRef.current) seekByClientX(e.clientX, canvasRef.current, false);
    };
    const onWinUp = () => setIsScrubbing(false);
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
    return () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    };
  }, [isScrubbing, duration, activeBackend]);

  const addCurrentMarker = () => {
    if (!asset || !duration) return;
    const t = Number(currentTime.toFixed(1));
    const label = window.prompt(`为 ${formatDuration(t)} 添加时间点标记（如：鼓点爆发 / 副歌）：`, '卡点');
    if (!label) return;
    const next: AssetMarker[] = [
      ...markers,
      { id: `${Date.now()}`, time: t, label: label.trim() || '标记' },
    ].sort((a, b) => a.time - b.time);
    onUpdateMarkers(asset.id, next);
  };

  const specShort = asset ? formatAudioSpecShort(asset) : '';
  const signalTooltip = useMemo(() => {
    if (activeBackend !== 'mpv' || !mpvState) {
      const webLabel = webAudioDevices.find((d) => d.id === settings.webAudioDeviceId)?.label || '系统默认端口';
      return `Web 音频引擎 · 输出端口: ${webLabel}`;
    }
    const inSr = mpvState.sourceParams?.samplerate ? formatSampleRate(mpvState.sourceParams.samplerate) : '-';
    const outSr = mpvState.outputParams?.samplerate ? formatSampleRate(mpvState.outputParams.samplerate) : '-';
    const devLabel = mpvAudioDevices.find((d) => d.id === settings.mpvAudioDevice)?.label || settings.mpvAudioDevice;
    return `mpv CoreAudio${settings.audioExclusive ? ' 独占直通' : ''} | 输入: ${inSr} ${mpvState.sourceParams?.format || ''} → 输出: ${outSr} ${mpvState.outputParams?.format || ''} | 端口: ${devLabel}`;
  }, [activeBackend, mpvState, mpvAudioDevices, webAudioDevices, settings]);

  return (
    <footer
      className="shrink-0 border-t px-4 py-2 flex flex-col gap-1.5 relative"
      style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
    >
      {/* Markers chip bar when markers exist */}
      {asset && markers.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10px]">
          <span className="opacity-50 shrink-0 flex items-center gap-1">
            <Flag className="w-3 h-3 text-amber-400" />
            时间点:
          </span>
          {markers.map((m) => (
            <span
              key={m.id}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0"
            >
              <button
                onClick={() => {
                  onSeek(m.time);
                  if (!isPlaying) onTogglePlay();
                }}
                className="hover:underline"
              >
                {formatDuration(m.time)} {m.label}
              </button>
              <button
                onClick={() => onUpdateMarkers(asset.id, markers.filter((x) => x.id !== m.id))}
                className="opacity-60 hover:opacity-100"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Audio Output Port & Channel Quick-Switch Popover */}
      {showAudioMenu && (
        <div
          className="absolute right-4 bottom-[82px] w-80 rounded-xl border border-white/15 shadow-2xl p-3.5 z-50 text-[11px] space-y-3"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="font-semibold text-[12px] flex items-center gap-1.5">
              <Headphones className="w-3.5 h-3.5 text-blue-400" />
              音频输出与信号链路
            </span>
            <button onClick={() => setShowAudioMenu(false)} className="opacity-60 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Live Signal Chain Readout */}
          <div className="rounded-lg bg-black/25 border border-white/10 px-2.5 py-2 space-y-1 text-[10px]">
            <div className="flex justify-between">
              <span className="opacity-55">当前引擎</span>
              <span className={activeBackend === 'mpv' ? 'text-amber-300 font-semibold' : 'text-blue-300'}>
                {activeBackend === 'mpv'
                  ? `mpv CoreAudio${settings.audioExclusive ? ' (独占 Bit-Perfect)' : ''}`
                  : 'Chromium Web Audio'}
              </span>
            </div>
            {activeBackend === 'mpv' && mpvState?.sourceParams?.samplerate && (
              <div className="flex justify-between">
                <span className="opacity-55">信号通路</span>
                <span className="tabular-nums text-emerald-300">
                  {formatSampleRate(mpvState.sourceParams.samplerate)} {mpvState.sourceParams.format || ''} →{' '}
                  {mpvState.outputParams?.samplerate
                    ? `${formatSampleRate(mpvState.outputParams.samplerate)} ${mpvState.outputParams.format || ''}`
                    : 'DAC'}
                </span>
              </div>
            )}
          </div>

          {/* Engine Mode */}
          <div className="space-y-1">
            <div className="opacity-60">音频引擎</div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['auto', '智能'],
                  ['mpv', 'mpv 发烧'],
                  ['html5', 'Web 轻量'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  disabled={id === 'mpv' && !mpvAvailable}
                  onClick={() => onUpdateSettings({ audioEngine: id })}
                  className={`py-1 rounded border text-center transition-colors disabled:opacity-35 ${
                    settings.audioEngine === id
                      ? 'bg-blue-600/25 border-blue-500/50 text-blue-300 font-medium'
                      : 'border-white/10 opacity-75 hover:opacity-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Output Port Picker */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="opacity-60">
                输出端口 ({activeBackend === 'mpv' || settings.audioEngine === 'mpv' ? 'CoreAudio' : '系统端口'})
              </span>
              <button
                onClick={onRefreshAudioDevices}
                className="opacity-60 hover:opacity-100 flex items-center gap-0.5 text-[10px]"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                刷新
              </button>
            </div>
            {mpvAvailable && settings.audioEngine !== 'html5' ? (
              <select
                value={settings.mpvAudioDevice}
                onChange={(e) => onUpdateSettings({ mpvAudioDevice: e.target.value })}
                className="w-full rounded-lg px-2 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value="auto">自动选择（跟随系统默认）</option>
                {mpvAudioDevices
                  .filter((d) => d.id !== 'auto')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
              </select>
            ) : (
              <select
                value={settings.webAudioDeviceId}
                onChange={(e) => onUpdateSettings({ webAudioDeviceId: e.target.value })}
                className="w-full rounded-lg px-2 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value="">默认输出设备</option>
                {webAudioDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* CoreAudio Exclusive Toggle */}
          {mpvAvailable && (
            <label className="flex items-center justify-between cursor-pointer">
              <span>CoreAudio 独占模式（绕过系统混音）</span>
              <input
                type="checkbox"
                checked={settings.audioExclusive}
                onChange={(e) => onUpdateSettings({ audioExclusive: e.target.checked })}
                className="w-3.5 h-3.5 accent-blue-500"
              />
            </label>
          )}

          {/* Channel Mode */}
          <div className="space-y-1">
            <div className="opacity-60">声道监听</div>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  ['stereo', '立体声'],
                  ['left', '左声道'],
                  ['right', '右声道'],
                  ['mono', '单声道'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => onUpdateSettings({ audioChannelMode: mode })}
                  className={`py-1 rounded border text-center ${
                    settings.audioChannelMode === mode
                      ? 'bg-blue-600/25 border-blue-500/50 text-blue-300 font-medium'
                      : 'border-white/10 opacity-75 hover:opacity-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Playback Speed */}
          <div className="space-y-1">
            <div className="opacity-60">试听倍速</div>
            <div className="grid grid-cols-6 gap-1">
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                <button
                  key={r}
                  onClick={() => onSpeedChange(r)}
                  className={`py-1 rounded border text-center tabular-nums ${
                    speed === r
                      ? 'bg-blue-600/25 border-blue-500/50 text-blue-300 font-medium'
                      : 'border-white/10 opacity-75 hover:opacity-100'
                  }`}
                >
                  {r}x
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="h-[62px] flex items-center gap-3 min-w-0">
        {/* Track / Video info + Clickable Immersive Player trigger */}
        <div className="w-48 lg:w-64 shrink-0 min-w-0">
          {asset ? (
            <button
              onClick={() => onOpenImmersive?.()}
              title="点击展开全屏沉浸播放界面（音乐歌词 / 电影字幕，快捷键 L）"
              className="group w-full flex items-center gap-2.5 text-left rounded-lg p-1 -m-1 hover:bg-white/[0.06] transition-colors min-w-0"
            >
              <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-white/[0.08] border border-white/10 shrink-0 flex items-center justify-center">
                {asset.thumbnail_path ? (
                  <img src={window.eagle.mediaUrl(asset.thumbnail_path)} alt="" className="w-full h-full object-cover" />
                ) : asset.media_type === 'video' ? (
                  <Video className="w-4 h-4 text-purple-400" />
                ) : (
                  <Music className="w-4 h-4 text-blue-400" />
                )}
                <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <ChevronUp className="w-4 h-4 text-white" />
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[13px] font-medium truncate group-hover:text-blue-400 transition-colors" title={asset.name}>
                    {asset.name}
                  </span>
                  {isHiResAudio(asset) && (
                    <span className="shrink-0 text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 font-bold">
                      Hi-Res
                    </span>
                  )}
                </div>
                <div className="text-[10px] opacity-60 truncate flex items-center gap-1.5" title={signalTooltip}>
                  <span className="truncate">
                    {asset.media_type === 'video'
                      ? `${asset.width > 0 ? `${asset.width}×${asset.height} · ` : ''}点击看电影/字幕`
                      : specShort || asset.folder_name}
                  </span>
                  {asset.media_type !== 'video' && (
                    <span
                      className={`shrink-0 px-1 rounded text-[9px] font-medium ${
                        activeBackend === 'mpv'
                          ? settings.audioExclusive
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-white/10 text-zinc-300'
                      }`}
                    >
                      {activeBackend === 'mpv' ? (settings.audioExclusive ? 'MPV独占' : 'MPV') : 'WEB'}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ) : (
            <div className="text-[11px] opacity-50">↑↓切歌 · Space播/停 · L词/影 · T打标</div>
          )}
        </div>

        {/* Transport controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onPrev}
            disabled={!asset}
            title="上一首 (↑)"
            className="p-1.5 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10 disabled:opacity-30"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={onTogglePlay}
            disabled={!asset}
            title="播放 / 暂停 (Space)"
            className="w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center shadow-lg shadow-blue-600/25 transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            onClick={onNext}
            disabled={!asset}
            title="下一首 (↓)"
            className="p-1.5 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10 disabled:opacity-30"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Waveform timeline */}
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <span className="text-[11px] opacity-70 tabular-nums w-10 text-right shrink-0">
            {formatDuration(currentTime)}
          </span>
          <div ref={waveContainerRef} className="relative flex-1 min-w-0 h-12 overflow-hidden">
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                setIsScrubbing(true);
                seekByClientX(e.clientX, e.currentTarget, !isPlaying);
              }}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoverRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
              }}
              onMouseLeave={() => setHoverRatio(null)}
              className="absolute inset-0 w-full h-full block cursor-pointer"
            />
          </div>
          <span className="text-[11px] opacity-50 tabular-nums w-10 shrink-0">{formatDuration(duration)}</span>
        </div>

        {/* Editor tools, audio port popover & volume */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={addCurrentMarker}
            disabled={!asset || !duration}
            title="在当前播放位置打时间点标记 (Marker)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-white/10 hover:bg-white/10 disabled:opacity-30"
          >
            <Flag className="w-3 h-3 text-amber-400" />
            标记
          </button>

          <button
            onClick={onToggleChorusPreview}
            title="高潮起播模式：开启后切歌自动跳过前奏，直接从高潮/副歌位置开始试听（3秒盲选BGM神器）"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-colors ${
              chorusPreview
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'border-white/10 opacity-70 hover:opacity-100'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            高潮起播
          </button>

          <button
            onClick={() => onOpenImmersive?.()}
            disabled={!asset || (asset.media_type !== 'music' && asset.media_type !== 'sfx' && asset.media_type !== 'video')}
            title="打开全屏歌词 / 电影字幕沉浸模式 (L)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-white/10 hover:bg-white/10 disabled:opacity-30"
          >
            <Captions className="w-3.5 h-3.5 text-blue-400" />
            <span className="hidden xl:inline">{asset?.media_type === 'video' ? '影院' : '歌词'}</span>
          </button>

          <button
            onClick={() => setShowAudioMenu((v) => !v)}
            title={signalTooltip}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-colors ${
              showAudioMenu || settings.audioExclusive || settings.audioChannelMode !== 'stereo' || speed !== 1
                ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                : 'border-white/10 opacity-75 hover:opacity-100'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">端口</span>
          </button>

          <button
            onClick={() => onLoopChange(!loop)}
            title="单曲循环"
            className={`p-1.5 rounded-md transition-colors ${
              loop ? 'bg-blue-500/20 text-blue-400' : 'opacity-60 hover:opacity-100 hover:bg-white/10'
            }`}
          >
            <Repeat className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 pl-1" title={`音量: ${muted ? 0 : volume}%`}>
            <button onClick={() => onMutedChange(!muted)} className="opacity-70 hover:opacity-100">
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
              className="w-16 accent-blue-500 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </footer>
  );
};
