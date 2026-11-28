import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flag,
  Flame,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Asset, AssetMarker } from '../types';
import { computeWaveformPeaks, formatDuration } from '../utils/format';

interface WaveformPlayerProps {
  asset: Asset | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onStop?: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  chorusPreview: boolean;
  chorusMode?: 'auto' | '20' | '30' | '40';
  onTrackEnded?: 'next' | 'loop' | 'stop';
  onToggleChorusPreview: () => void;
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
  chorusPreview,
  chorusMode = 'auto',
  onTrackEnded = 'next',
  onToggleChorusPreview,
  onWaveformComputed,
  onUpdateMarkers,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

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
    audioRef.current.volume = muted ? 0 : volume;
    audioRef.current.loop = loop || onTrackEnded === 'loop';
  }, [volume, muted, loop, onTrackEnded, audioRef]);

  // Track container width smoothly with ResizeObserver so canvas never overflows on window resize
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
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    setDuration(asset.duration || 0);
    setCurrentTime(0);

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
        .then(({ peaks: computed, duration: decodedDuration }) => {
          if (cancelled) return;
          setPeaks(computed);
          if (decodedDuration > 0) setDuration(decodedDuration);
          onWaveformComputed(asset.id, JSON.stringify(computed), decodedDuration);
        })
        .catch(() => {});
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [asset?.id]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onLoaded = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
        if (chorusPreview && audio.currentTime < 1) {
          audio.currentTime = audio.duration * climaxRatio;
        }
      }
    };
    const onEnded = () => {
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
  }, [audioRef, chorusPreview, climaxRatio, loop, onTrackEnded, onNext, onStop]);

  // Draw waveform + markers on Canvas (fully responsive to containerWidth)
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
    // Downsample bars gracefully on very narrow windows so bars stay crisp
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

    // Draw Marker flags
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
    const audio = audioRef.current;
    if (!audio) return;
    const totalDur = audio.duration && Number.isFinite(audio.duration) ? audio.duration : duration;
    if (!totalDur) return;
    const rect = targetEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextTime = ratio * totalDur;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
    if (autoPlay && audio.paused) {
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
  }, [isScrubbing, duration]);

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

  return (
    <footer
      className="shrink-0 border-t px-4 py-2 flex flex-col gap-1.5"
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
                  if (audioRef.current) {
                    audioRef.current.currentTime = m.time;
                    if (!isPlaying) onTogglePlay();
                  }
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

      <div className="h-[62px] flex items-center gap-3 min-w-0">
        {/* Track info */}
        <div className="w-40 lg:w-52 shrink-0 min-w-0">
          {asset ? (
            <>
              <div className="text-[13px] font-medium truncate" title={asset.name}>
                {asset.name}
              </div>
              <div className="text-[11px] opacity-55 truncate">{asset.folder_name}</div>
            </>
          ) : (
            <div className="text-[11px] opacity-50">
              ↑↓切歌 · Space播/停 · ⌘J跳转 · T打标
            </div>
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
          <span className="text-[11px] opacity-50 tabular-nums w-10 shrink-0">
            {formatDuration(duration)}
          </span>
        </div>

        {/* Editor tools & volume */}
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
            onClick={() => setLoop((v) => !v)}
            title="单曲循环"
            className={`p-1.5 rounded-md transition-colors ${
              loop ? 'bg-blue-500/20 text-blue-400' : 'opacity-60 hover:opacity-100 hover:bg-white/10'
            }`}
          >
            <Repeat className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 pl-1">
            <button onClick={() => setMuted((m) => !m)} className="opacity-70 hover:opacity-100">
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setMuted(false);
                setVolume(parseFloat(e.target.value));
              }}
              className="w-16 accent-blue-500 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </footer>
  );
};
