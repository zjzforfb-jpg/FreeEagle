import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Film,
  Repeat,
  RotateCcw,
  StepBack,
  StepForward,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Asset } from '../types';
import { applyMediaSinkId, formatDuration, formatFileSize } from '../utils/format';

interface LightboxModalProps {
  asset: Asset | null;
  videoAutoPlay?: boolean;
  videoMutedDefault?: boolean;
  webAudioDeviceId?: string;
  mpvAvailable?: boolean;
  onOpenMpvCinema?: (asset: Asset) => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToast: (msg: string) => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  asset,
  videoAutoPlay = true,
  videoMutedDefault = false,
  webAudioDeviceId = '',
  mpvAvailable = false,
  onOpenMpvCinema,
  onClose,
  onPrev,
  onNext,
  onToast,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  // Video controls
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPlaybackRate(1);
    setLoopA(null);
    setLoopB(null);
    setVideoError(false);
  }, [asset?.id]);

  useEffect(() => {
    if (asset?.media_type === 'video' && videoRef.current && webAudioDeviceId) {
      applyMediaSinkId(videoRef.current, webAudioDeviceId);
    }
  }, [asset?.id, asset?.media_type, webAudioDeviceId]);

  useEffect(() => {
    if (!asset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') onPrev();
      if (e.key === 'ArrowRight') onNext();
      if (asset.media_type === 'video' && videoRef.current) {
        if (e.code === 'Space') {
          e.preventDefault();
          if (videoRef.current.paused) videoRef.current.play().catch(() => {});
          else videoRef.current.pause();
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
  }, [asset, onClose, onPrev, onNext]);

  // Video A-B loop watcher
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
    const onTime = () => {
      if (loopA !== null && loopB !== null && loopB > loopA && v.currentTime >= loopB) {
        v.currentTime = loopA;
      }
    };
    v.addEventListener('timeupdate', onTime);
    return () => v.removeEventListener('timeupdate', onTime);
  }, [playbackRate, loopA, loopB, asset?.id]);

  if (!asset) return null;

  const colors: string[] = (() => {
    try {
      return asset.colors_json ? JSON.parse(asset.colors_json) : [];
    } catch {
      return [];
    }
  })();

  const captureVideoFrame = () => {
    const v = videoRef.current;
    if (!v) return;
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
    onToast('已导出当前视频帧截图');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col">
      {/* Top Bar */}
      <div className="h-12 px-5 flex items-center justify-between border-b border-white/10 shrink-0 text-white">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-blue-600/30 text-blue-300 font-semibold">
            {asset.ext}
          </span>
          <span className="text-[13px] font-medium truncate">{asset.name}</span>
          <span className="text-[11px] text-zinc-400">
            {asset.width > 0 ? `${asset.width}×${asset.height} · ` : ''}
            {asset.video_codec ? `${asset.video_codec} · ` : ''}
            {asset.fps > 0 ? `${asset.fps}fps · ` : ''}
            {formatFileSize(asset.size)}
          </span>
          {asset.hdr_type && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-600/40 text-purple-200 font-semibold">
              {asset.hdr_type}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Dominant colors palette */}
          {colors.length > 0 && (
            <div className="flex items-center gap-1 mr-3">
              {colors.map((hex) => (
                <button
                  key={hex}
                  onClick={() => {
                    window.eagle.copyText(hex);
                    onToast(`已复制色值 ${hex}`);
                  }}
                  title={`点击复制 ${hex}`}
                  className="w-4 h-4 rounded-full border border-white/30 hover:scale-125 transition-transform"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}

          {asset.media_type === 'image' && (
            <>
              <button
                onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
                className="p-1.5 rounded hover:bg-white/10"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-[11px] tabular-nums w-11 text-center">{Math.round(zoom * 100)}%</span>
              <button
                onClick={() => setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
                className="p-1.5 rounded hover:bg-white/10"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="p-1.5 rounded hover:bg-white/10"
                title="重置缩放"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </>
          )}

          {asset.media_type === 'video' && (
            <div className="flex items-center gap-1.5 text-[11px]">
              {[0.5, 1, 1.5, 2].map((rate) => (
                <button
                  key={rate}
                  onClick={() => setPlaybackRate(rate)}
                  className={`px-2 py-0.5 rounded ${
                    playbackRate === rate ? 'bg-blue-600 text-white' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {rate}x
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
                title="设置 A-B 片段循环"
                onClick={() => {
                  if (!videoRef.current) return;
                  const t = videoRef.current.currentTime;
                  if (loopA === null) {
                    setLoopA(t);
                    onToast(`已设循环起点 A: ${formatDuration(t)}`);
                  } else if (loopB === null) {
                    setLoopB(t);
                    onToast(`A-B 循环已开启 (${formatDuration(loopA)} - ${formatDuration(t)})`);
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
              <button
                onClick={captureVideoFrame}
                title="导出当前帧截图"
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 flex items-center gap-1"
              >
                <Camera className="w-3.5 h-3.5" />
                截图
              </button>
              {mpvAvailable && onOpenMpvCinema && (
                <button
                  onClick={() => {
                    videoRef.current?.pause();
                    onOpenMpvCinema(asset);
                  }}
                  title="切换至 mpv 影院硬解引擎（支持 MKV / HDR Tone-Mapping / ProRes / 多音轨字幕）"
                  className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white font-medium flex items-center gap-1"
                >
                  <Film className="w-3.5 h-3.5" />
                  mpv 影院硬解
                </button>
              )}
            </div>
          )}

          <button
            onClick={async () => {
              await window.eagle.copyFileToClipboard(asset.path);
              onToast('已复制文件到剪贴板');
            }}
            className="p-1.5 rounded hover:bg-white/10"
            title="复制文件 (⌘C)"
          >
            <Copy className="w-4 h-4" />
          </button>

          <button onClick={onClose} className="p-1.5 rounded hover:bg-white/15 ml-2">
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div
        className="flex-1 relative flex items-center justify-center overflow-hidden"
        onWheel={(e) => {
          if (asset.media_type !== 'image') return;
          e.preventDefault();
          setZoom((z) => Math.max(0.25, Math.min(6, Number((z - e.deltaY * 0.0015).toFixed(2)))));
        }}
        onMouseDown={(e) => {
          if (asset.media_type !== 'image') return;
          setDragging(true);
          dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setPan({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y });
        }}
        onMouseUp={() => setDragging(false)}
      >
        <button
          onClick={onPrev}
          className="absolute left-4 z-10 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 text-white flex items-center justify-center"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {asset.media_type === 'image' && (
          <img
            src={window.eagle.mediaUrl(asset.path)}
            alt={asset.name}
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: dragging ? 'none' : 'transform 120ms ease-out',
            }}
            className="max-w-[90vw] max-h-[82vh] object-contain cursor-grab active:cursor-grabbing"
          />
        )}

        {asset.media_type === 'video' && (
          videoError ? (
            <div className="flex flex-col items-center justify-center p-8 rounded-2xl bg-zinc-900/90 border border-white/15 text-white text-center max-w-md space-y-3">
              <Film className="w-10 h-10 text-purple-400" />
              <div className="text-[14px] font-semibold">浏览器内核不支持该视频封装或编码</div>
              <div className="text-[12px] text-zinc-400">
                MKV / AVI / TS / ProRes / HEVC 10-bit / AC3 音轨电影建议使用内置 mpv 影院引擎硬解播放。
              </div>
              {mpvAvailable && onOpenMpvCinema ? (
                <button
                  onClick={() => onOpenMpvCinema(asset)}
                  className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[13px] font-medium flex items-center gap-2"
                >
                  <Film className="w-4 h-4" />
                  立即用 mpv 影院引擎打开
                </button>
              ) : (
                <div className="text-[11px] text-amber-300">请先安装 mpv：brew install mpv</div>
              )}
            </div>
          ) : (
            <video
              ref={videoRef}
              src={window.eagle.mediaUrl(asset.path)}
              controls
              autoPlay={videoAutoPlay}
              muted={videoMutedDefault}
              onError={() => setVideoError(true)}
              className="max-w-[90vw] max-h-[82vh] rounded-lg shadow-2xl bg-black"
            />
          )
        )}

        {asset.media_type === 'pdf' && (
          <iframe
            src={window.eagle.mediaUrl(asset.path)}
            title={asset.name}
            className="w-[84vw] h-[84vh] rounded-lg bg-white"
          />
        )}

        <button
          onClick={onNext}
          className="absolute right-4 z-10 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 text-white flex items-center justify-center"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
