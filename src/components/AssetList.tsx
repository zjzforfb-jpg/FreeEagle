import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileText,
  FolderOpen,
  GripVertical,
  Heart,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Star,
  Tag as TagIcon,
  Trash2,
  Video,
} from 'lucide-react';
import type { Asset, Folder, ScanProgress, Tag } from '../types';
import {
  formatBitDepth,
  formatDuration,
  formatFileSize,
  formatSampleRate,
  isHiResAudio,
  isLosslessAudio,
} from '../utils/format';

interface AssetListProps {
  assets: Asset[];
  selectedIds: Set<number>;
  focusAssetId: number | null;
  revealTrigger?: number;
  playingAssetId: number | null;
  isPlaying: boolean;
  viewMode: 'list' | 'grid';
  cardSize: number;
  isTrashView: boolean;
  activeFolder: Folder | null;
  scanProgress: ScanProgress | null;
  totalFolders: number;
  scannedFolders: number;
  onSelectAsset: (asset: Asset, e: React.MouseEvent) => void;
  onPlayAsset: (asset: Asset) => void;
  onOpenLightbox: (asset: Asset) => void;
  onToggleFavorite: (asset: Asset) => void;
  onRateAsset: (asset: Asset, rating: number) => void;
  onUpdateNotes: (assetId: number, notes: string) => void;
  onScanFolder: (folderId: number) => void;
  onScanAllFolders: () => void;
  onOpenQuickTag: () => void;
  onBatchRate: (rating: number) => void;
  onBatchTrash: (restore?: boolean) => void;
  onEmptyTrash: () => void;
  onContextMenu: (asset: Asset, x: number, y: number) => void;
}

const ROW_HEIGHT = 48;
const GRID_GAP = 12;

interface ColWidths {
  name: number;
  wave: number;
  tags: number;
  notes: number;
}

const DEFAULT_COL_WIDTHS: ColWidths = {
  name: 240,
  wave: 100,
  tags: 210,
  notes: 165,
};

function loadColWidths(): ColWidths {
  try {
    const raw = localStorage.getItem('fe-col-widths');
    if (raw) return { ...DEFAULT_COL_WIDTHS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_COL_WIDTHS;
}

const MiniWaveform = memo<{ waveformJson: string | null; active: boolean }>(({ waveformJson, active }) => {
  const bars = useMemo(() => {
    if (waveformJson) {
      try {
        const parsed: number[] = JSON.parse(waveformJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const step = Math.max(1, Math.floor(parsed.length / 24));
          const sampled: number[] = [];
          for (let i = 0; i < parsed.length && sampled.length < 24; i += step) {
            sampled.push(parsed[i]);
          }
          return sampled;
        }
      } catch {
        // fallback
      }
    }
    return null;
  }, [waveformJson]);

  if (!bars) {
    return (
      <div className="w-24 h-5 flex items-center gap-[2px] opacity-30">
        {Array.from({ length: 16 }).map((_, i) => (
          <div
            key={i}
            className="w-[2px] rounded-full bg-current"
            style={{ height: `${25 + ((i * 19) % 60)}%` }}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="w-24 h-5 flex items-center gap-[1.5px]">
      {bars.map((v, i) => (
        <div
          key={i}
          className={`w-[2px] rounded-full ${active ? 'bg-blue-400' : 'bg-zinc-500/70'}`}
          style={{ height: `${Math.max(15, Math.round(v * 100))}%` }}
        />
      ))}
    </div>
  );
});

/** Horizontally draggable / wheel-scrollable tag strip without triggering row file drag */
const DraggableTagStrip: React.FC<{ tags: Tag[] }> = memo(({ tags }) => {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  if (tags.length === 0) {
    return <span className="text-[10px] opacity-35 select-none">无标签</span>;
  }

  return (
    <div
      ref={stripRef}
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!stripRef.current) return;
        dragState.current = {
          active: true,
          startX: e.clientX,
          scrollLeft: stripRef.current.scrollLeft,
          moved: false,
        };
      }}
      onMouseMove={(e) => {
        if (!dragState.current.active || !stripRef.current) return;
        const dx = e.clientX - dragState.current.startX;
        if (Math.abs(dx) > 3) dragState.current.moved = true;
        stripRef.current.scrollLeft = dragState.current.scrollLeft - dx;
      }}
      onMouseUp={(e) => {
        if (dragState.current.moved) e.stopPropagation();
        dragState.current.active = false;
      }}
      onMouseLeave={() => {
        dragState.current.active = false;
      }}
      onWheel={(e) => {
        if (stripRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          stripRef.current.scrollLeft += e.deltaY;
        }
      }}
      title={tags.map((t) => `#${t.name}`).join('  ')}
      className="flex items-center gap-1 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing py-1"
    >
      {tags.map((tag) => (
        <span
          key={tag.id}
          className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] whitespace-nowrap"
        >
          {tag.name}
        </span>
      ))}
    </div>
  );
});

/** Inline editable notes cell in list view */
const InlineNotesCell: React.FC<{
  assetId: number;
  notes: string;
  onSave: (assetId: number, notes: string) => void;
}> = memo(({ assetId, notes, onSave }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(notes);

  useEffect(() => {
    setDraft(notes);
  }, [notes, assetId]);

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            setEditing(false);
            if (draft !== notes) onSave(assetId, draft);
          } else if (e.key === 'Escape') {
            setDraft(notes);
            setEditing(false);
          }
        }}
        onBlur={() => {
          setEditing(false);
          if (draft !== notes) onSave(assetId, draft);
        }}
        placeholder="输入剪辑备注..."
        className="w-full px-1.5 py-0.5 rounded text-[11px] border border-blue-500/60 focus:outline-none"
        style={{ backgroundColor: 'var(--bg-input)' }}
      />
    );
  }

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      onMouseDown={(e) => e.stopPropagation()}
      title={notes ? `${notes}\n（点击编辑备注）` : '点击添加剪辑备注'}
      className={`text-[11px] truncate px-1.5 py-1 rounded hover:bg-white/[0.06] cursor-text ${
        notes ? 'opacity-85' : 'opacity-30'
      }`}
    >
      {notes || '添加备注...'}
    </div>
  );
});

const VideoThumb: React.FC<{ asset: Asset }> = ({ asset }) => {
  const [frameIdx, setFrameIdx] = useState<number | null>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!asset.sprite_path) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    setFrameIdx(Math.floor(ratio * 6));
  };

  return (
    <div
      className="w-full h-full relative overflow-hidden bg-black flex items-center justify-center"
      onMouseMove={handleMove}
      onMouseLeave={() => setFrameIdx(null)}
    >
      {frameIdx !== null && asset.sprite_path ? (
        <div
          className="w-full h-full bg-no-repeat bg-cover"
          style={{
            backgroundImage: `url("${window.eagle.mediaUrl(asset.sprite_path)}")`,
            backgroundSize: '600% 100%',
            backgroundPosition: `${(frameIdx / 5) * 100}% 0%`,
          }}
        />
      ) : asset.thumbnail_path ? (
        <img
          src={window.eagle.mediaUrl(asset.thumbnail_path)}
          alt={asset.name}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        <Video className="w-8 h-8 text-purple-400/70" />
      )}
      {frameIdx !== null && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/50">
          <div className="h-full bg-blue-500" style={{ width: `${((frameIdx + 1) / 6) * 100}%` }} />
        </div>
      )}
    </div>
  );
};

interface CardItemProps {
  asset: Asset;
  isSelected: boolean;
  isCurrentPlaying: boolean;
  onSelectAsset: (asset: Asset, e: React.MouseEvent) => void;
  onPlayAsset: (asset: Asset) => void;
  onOpenLightbox: (asset: Asset) => void;
  onContextMenu: (asset: Asset, x: number, y: number) => void;
  onDragStartAsset: (asset: Asset) => void;
}

const GridCard = memo<CardItemProps>(
  ({ asset, isSelected, isCurrentPlaying, onSelectAsset, onPlayAsset, onOpenLightbox, onContextMenu, onDragStartAsset }) => {
    const isBrokenAudio =
      asset.is_broken === 1 || ((asset.media_type === 'music' || asset.media_type === 'sfx') && asset.duration <= 0);
    return (
      <div
        draggable
        onDragStart={(e) => {
          e.preventDefault();
          onDragStartAsset(asset);
        }}
        onClick={(e) => onSelectAsset(asset, e)}
        onDoubleClick={() =>
          asset.media_type === 'music' || asset.media_type === 'sfx' ? onPlayAsset(asset) : onOpenLightbox(asset)
        }
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(asset, e.clientX, e.clientY);
        }}
        className={`group rounded-xl border p-2.5 cursor-pointer transition-colors flex flex-col justify-between h-full ${
          isSelected
            ? 'bg-blue-600/20 border-blue-500/60 ring-1 ring-blue-500/40'
            : 'border-white/[0.07] hover:border-white/20'
        }`}
        style={!isSelected ? { backgroundColor: 'var(--bg-panel)' } : undefined}
      >
        <div>
          <div className="aspect-[16/10] rounded-lg bg-black/40 mb-2 flex items-center justify-center relative overflow-hidden">
            {asset.media_type === 'image' ? (
              <img
                src={window.eagle.mediaUrl(asset.thumbnail_path || asset.path)}
                alt={asset.name}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            ) : asset.media_type === 'video' ? (
              <VideoThumb asset={asset} />
            ) : asset.media_type === 'pdf' ? (
              <FileText className="w-8 h-8 text-rose-400/80" />
            ) : asset.thumbnail_path ? (
              <img
                src={window.eagle.mediaUrl(asset.thumbnail_path)}
                alt={asset.name}
                className="w-full h-full object-contain p-2 opacity-85"
                loading="lazy"
              />
            ) : (
              <MiniWaveform waveformJson={asset.waveform_json} active={isCurrentPlaying} />
            )}

            {asset.media_type === 'music' || asset.media_type === 'sfx' ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayAsset(asset);
                }}
                className={`absolute inset-0 m-auto w-9 h-9 rounded-full bg-blue-600/90 text-white flex items-center justify-center shadow-lg transition-opacity ${
                  isCurrentPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {isCurrentPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLightbox(asset);
                }}
                className="absolute top-1.5 right-1.5 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}

            {isBrokenAudio ? (
              <span
                title="文件损坏或非有效音频"
                className="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded bg-rose-600/85 text-white flex items-center gap-0.5"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                损坏
              </span>
            ) : (asset.media_type === 'music' || asset.media_type === 'sfx') && isHiResAudio(asset) ? (
              <span className="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded bg-amber-500/90 text-black font-bold">
                Hi-Res
              </span>
            ) : (asset.media_type === 'music' || asset.media_type === 'sfx') && isLosslessAudio(asset) ? (
              <span className="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/85 text-black font-semibold">
                无损
              </span>
            ) : asset.media_type === 'video' && asset.hdr_type ? (
              <span className="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded bg-purple-500/90 text-white font-semibold">
                {asset.hdr_type}
              </span>
            ) : asset.media_type === 'video' && asset.width >= 3840 ? (
              <span className="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/90 text-black font-bold">
                4K
              </span>
            ) : null}

            <span className="absolute bottom-1.5 right-1.5 text-[10px] px-1.5 py-0.5 rounded bg-black/75 text-zinc-100 tabular-nums">
              {asset.media_type === 'image' || asset.media_type === 'pdf'
                ? asset.ext.toUpperCase()
                : formatDuration(asset.duration)}
            </span>
          </div>

          <div className="text-[12px] font-medium truncate" title={asset.name}>
            {asset.name}
          </div>
          <div className="text-[10px] opacity-50 truncate mt-0.5">
            {asset.notes
              ? `📝 ${asset.notes}`
              : asset.sample_rate > 48000 && isLosslessAudio(asset)
              ? `${formatSampleRate(asset.sample_rate)} ${formatBitDepth(asset.bit_depth)}`.trim()
              : asset.tags[0]
              ? `#${asset.tags[0].name}`
              : asset.folder_name}{' '}
            · {formatFileSize(asset.size)}
          </div>
        </div>
      </div>
    );
  }
);

export const AssetList: React.FC<AssetListProps> = ({
  assets,
  selectedIds,
  focusAssetId,
  revealTrigger = 0,
  playingAssetId,
  isPlaying,
  viewMode,
  cardSize,
  isTrashView,
  activeFolder,
  scanProgress,
  totalFolders,
  scannedFolders,
  onSelectAsset,
  onPlayAsset,
  onOpenLightbox,
  onToggleFavorite,
  onRateAsset,
  onUpdateNotes,
  onScanFolder,
  onScanAllFolders,
  onOpenQuickTag,
  onBatchRate,
  onBatchTrash,
  onEmptyTrash,
  onContextMenu,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState({ w: 900, h: 700 });
  const [colWidths, setColWidths] = useState<ColWidths>(loadColWidths);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewport({ w: el.clientWidth || 900, h: el.clientHeight || 700 });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [viewMode, assets.length === 0]);

  // Persist column widths
  useEffect(() => {
    localStorage.setItem('fe-col-widths', JSON.stringify(colWidths));
  }, [colWidths]);

  // Auto-scroll to focused item when navigating via keyboard ↑ / ↓ or returning from ImmersivePlayer
  useEffect(() => {
    if (!focusAssetId || !scrollRef.current) return;
    const idx = assets.findIndex((a) => a.id === focusAssetId);
    if (idx < 0) return;

    const el = scrollRef.current;
    const curTop = el.scrollTop;
    const viewH = el.clientHeight || 700;

    if (viewMode === 'list') {
      const itemTop = idx * ROW_HEIGHT;
      const itemBottom = itemTop + ROW_HEIGHT;
      if (revealTrigger > 0 && (itemTop < curTop || itemBottom > curTop + viewH)) {
        el.scrollTo({ top: Math.max(0, itemTop - viewH / 2 + ROW_HEIGHT / 2), behavior: 'smooth' });
      } else if (itemTop < curTop) {
        el.scrollTo({ top: itemTop, behavior: 'smooth' });
      } else if (itemBottom > curTop + viewH) {
        el.scrollTo({ top: itemBottom - viewH, behavior: 'smooth' });
      }
    } else {
      const innerW = Math.max(200, viewport.w - 32);
      const cols = Math.max(1, Math.floor((innerW + GRID_GAP) / (cardSize + GRID_GAP)));
      const colW = (innerW - GRID_GAP * (cols - 1)) / cols;
      const cardH = Math.round((colW * 10) / 16) + 66;
      const rowStride = cardH + GRID_GAP;
      const rowIdx = Math.floor(idx / cols);
      const itemTop = rowIdx * rowStride;
      const itemBottom = itemTop + cardH;
      if (revealTrigger > 0 && (itemTop < curTop || itemBottom > curTop + viewH)) {
        el.scrollTo({ top: Math.max(0, itemTop - viewH / 2 + cardH / 2), behavior: 'smooth' });
      } else if (itemTop < curTop) {
        el.scrollTo({ top: itemTop, behavior: 'smooth' });
      } else if (itemBottom > curTop + viewH) {
        el.scrollTo({ top: itemBottom - viewH + 16, behavior: 'smooth' });
      }
    }
  }, [focusAssetId, revealTrigger, assets, viewMode, cardSize, viewport.w]);

  const handleDragAsset = (asset: Asset) => {
    if (selectedIds.has(asset.id) && selectedIds.size > 1) {
      const paths = assets.filter((a) => selectedIds.has(a.id)).map((a) => a.path);
      window.eagle.startDrag(paths.length > 0 ? paths : asset.path);
    } else {
      window.eagle.startDrag(asset.path);
    }
  };

  const startColResize = (colKey: keyof ColWidths, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidths[colKey];
    const minW = colKey === 'wave' ? 76 : 95;

    const onMove = (me: MouseEvent) => {
      const nextW = Math.max(minW, Math.min(480, startW + (me.clientX - startX)));
      setColWidths((prev) => ({ ...prev, [colKey]: nextW }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const isScanningThisFolder = Boolean(
    scanProgress && !scanProgress.done && activeFolder && scanProgress.folderId === activeFolder.id
  );

  const BatchBar =
    selectedIds.size > 1 || isTrashView ? (
      <div
        className="px-4 py-2 border-b flex items-center justify-between text-[12px] shrink-0"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3">
          {selectedIds.size > 1 && <span className="font-medium text-blue-400">已选中 {selectedIds.size} 项</span>}
          {isTrashView && <span className="text-rose-400 font-medium">回收站（仅从索引移出，不删除硬盘原文件）</span>}
        </div>
        <div className="flex items-center gap-2">
          {!isTrashView && selectedIds.size > 1 && (
            <>
              <button
                onClick={onOpenQuickTag}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] flex items-center gap-1"
              >
                <TagIcon className="w-3 h-3" />
                批量打标签 (T)
              </button>
              <div className="flex items-center gap-0.5 px-2 py-1 rounded bg-white/5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button key={s} onClick={() => onBatchRate(s)} title={`批量打 ${s} 星`}>
                    <Star className="w-3.5 h-3.5 text-amber-400 hover:fill-amber-400" />
                  </button>
                ))}
              </div>
              <button
                onClick={() => onBatchTrash(false)}
                className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                移入回收站
              </button>
            </>
          )}
          {isTrashView && (
            <>
              {selectedIds.size > 0 && (
                <button
                  onClick={() => onBatchTrash(true)}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  还原选中项
                </button>
              )}
              {assets.length > 0 && (
                <button
                  onClick={onEmptyTrash}
                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  清空回收站索引
                </button>
              )}
            </>
          )}
        </div>
      </div>
    ) : null;

  if (activeFolder && !activeFolder.is_virtual && activeFolder.scanned === 0 && assets.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div
          className="max-w-md w-full border rounded-2xl p-7 shadow-xl"
          style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="w-12 h-12 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center mx-auto mb-4">
            <FolderOpen className="w-6 h-6 text-blue-400" />
          </div>
          <h2 className="text-[15px] font-semibold mb-1.5">{activeFolder.display_name}</h2>
          <p className="text-[11px] opacity-50 break-all mb-4">{activeFolder.path}</p>

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[12px] mb-6">
            <Music className="w-3.5 h-3.5 text-blue-400" />
            <span>发现 {activeFolder.file_count_preview} 个媒体文件（尚未导入）</span>
          </div>

          {isScanningThisFolder && scanProgress ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px] text-blue-400">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  正在解析媒体信息并自动打标签...
                </span>
                <span className="tabular-nums">
                  {scanProgress.current} / {scanProgress.total}
                </span>
              </div>
              <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-150"
                  style={{
                    width: `${scanProgress.total > 0 ? (scanProgress.current / scanProgress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2.5">
              <button
                onClick={() => onScanFolder(activeFolder.id)}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-medium flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                导入此文件夹素材
              </button>
              <button
                onClick={() => window.eagle.showInFinder(activeFolder.path)}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-[13px]"
              >
                在 Finder 查看
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (assets.length === 0) {
    return (
      <div className="flex-1 flex flex-col">
        {BatchBar}
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div
            className="max-w-md w-full border rounded-2xl p-7"
            style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="w-12 h-12 rounded-xl bg-blue-500/15 border border-blue-500/20 flex items-center justify-center mx-auto mb-4">
              <Music className="w-6 h-6 text-blue-400" />
            </div>
            <h2 className="text-[15px] font-semibold mb-2">
              {isTrashView
                ? '回收站是空的'
                : totalFolders > 0 && scannedFolders === 0
                ? `已导入 ${totalFolders} 个文件夹（素材暂未导入）`
                : '暂无匹配的素材'}
            </h2>
            <p className="text-[12px] opacity-60 leading-relaxed mb-5">
              {isTrashView
                ? '移入回收站的素材会显示在这里，随时可以还原。'
                : '尝试切换左侧标签、调整搜索关键词或放宽上方筛选条件。'}
            </p>
            {!isTrashView && totalFolders > 0 && scannedFolders < totalFolders && (
              <button
                onClick={onScanAllFolders}
                disabled={Boolean(scanProgress && !scanProgress.done)}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[13px] font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                批量导入剩余 {totalFolders - scannedFolders} 个文件夹
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // VIRTUALIZED GRID VIEW
  if (viewMode === 'grid') {
    const innerW = Math.max(200, viewport.w - 32);
    const cols = Math.max(1, Math.floor((innerW + GRID_GAP) / (cardSize + GRID_GAP)));
    const colW = (innerW - GRID_GAP * (cols - 1)) / cols;
    const cardH = Math.round((colW * 10) / 16) + 66;
    const rowStride = cardH + GRID_GAP;
    const totalRows = Math.ceil(assets.length / cols);
    const totalHeight = totalRows * rowStride;

    const overscanRows = 3;
    const startRow = Math.max(0, Math.floor(scrollTop / rowStride) - overscanRows);
    const endRow = Math.min(totalRows, Math.ceil((scrollTop + viewport.h) / rowStride) + overscanRows);

    const visibleRows: number[] = [];
    for (let r = startRow; r < endRow; r++) visibleRows.push(r);

    return (
      <div className="flex-1 flex flex-col min-h-0">
        {BatchBar}
        <div
          ref={scrollRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="flex-1 overflow-y-auto p-4 relative"
        >
          <div style={{ height: totalHeight, position: 'relative' }}>
            {visibleRows.map((rowIdx) => {
              const rowStart = rowIdx * cols;
              const rowItems = assets.slice(rowStart, rowStart + cols);
              return (
                <div
                  key={rowIdx}
                  style={{
                    position: 'absolute',
                    top: rowIdx * rowStride,
                    left: 0,
                    right: 0,
                    height: cardH,
                    display: 'grid',
                    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    gap: GRID_GAP,
                  }}
                >
                  {rowItems.map((asset) => (
                    <GridCard
                      key={asset.id}
                      asset={asset}
                      isSelected={selectedIds.has(asset.id)}
                      isCurrentPlaying={asset.id === playingAssetId && isPlaying}
                      onSelectAsset={onSelectAsset}
                      onPlayAsset={onPlayAsset}
                      onOpenLightbox={onOpenLightbox}
                      onContextMenu={onContextMenu}
                      onDragStartAsset={handleDragAsset}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // VIRTUALIZED LIST VIEW WITH RESIZABLE COLUMNS, DRAGGABLE TAGS & EDITABLE NOTES
  const gridTemplateColumns = `24px 32px minmax(140px, ${colWidths.name}px) ${colWidths.wave}px minmax(120px, ${colWidths.tags}px) minmax(100px, ${colWidths.notes}px) 54px 82px 30px`;
  const totalHeight = assets.length * ROW_HEIGHT;
  const overscan = 8;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - overscan);
  const endIdx = Math.min(assets.length, Math.ceil((scrollTop + viewport.h) / ROW_HEIGHT) + overscan);
  const visibleAssets = assets.slice(startIdx, endIdx);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {BatchBar}

      {/* Resizable Table Header */}
      <div
        style={{
          gridTemplateColumns,
          backgroundColor: 'var(--bg-main)',
          borderColor: 'var(--border-subtle)',
        }}
        className="grid items-center gap-2 px-3 py-2 border-b text-[11px] font-medium opacity-60 shrink-0 select-none"
      >
        <span />
        <span />
        <div className="relative flex items-center justify-between pr-2">
          <span>名称</span>
          <div
            onMouseDown={(e) => startColResize('name', e)}
            title="左右拖动调整名称列宽"
            className="w-1.5 h-4 cursor-col-resize hover:bg-blue-500/60 rounded"
          />
        </div>
        <div className="relative flex items-center justify-between pr-2">
          <span>波形 / 预览</span>
          <div
            onMouseDown={(e) => startColResize('wave', e)}
            title="左右拖动调整波形列宽"
            className="w-1.5 h-4 cursor-col-resize hover:bg-blue-500/60 rounded"
          />
        </div>
        <div className="relative flex items-center justify-between pr-2">
          <span title="在下方标签区域按住鼠标或滚轮可左右滑动查看全部标签">标签（可左右拖动）</span>
          <div
            onMouseDown={(e) => startColResize('tags', e)}
            title="左右拖动调整标签列宽"
            className="w-1.5 h-4 cursor-col-resize hover:bg-blue-500/60 rounded"
          />
        </div>
        <div className="relative flex items-center justify-between pr-2">
          <span>剪辑备注</span>
          <div
            onMouseDown={(e) => startColResize('notes', e)}
            title="左右拖动调整备注列宽"
            className="w-1.5 h-4 cursor-col-resize hover:bg-blue-500/60 rounded"
          />
        </div>
        <span className="text-right">时长</span>
        <span className="text-center">星级</span>
        <span />
      </div>

      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto relative"
      >
        <div style={{ height: totalHeight, position: 'relative' }}>
          <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
            {visibleAssets.map((asset) => {
              const isSelected = selectedIds.has(asset.id);
              const isCurrent = asset.id === playingAssetId;
              const isCurrentPlaying = isCurrent && isPlaying;
              const isBrokenAudio =
                asset.is_broken === 1 || ((asset.media_type === 'music' || asset.media_type === 'sfx') && asset.duration <= 0);

              return (
                <div
                  key={asset.id}
                  style={{ height: ROW_HEIGHT, gridTemplateColumns }}
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault();
                    handleDragAsset(asset);
                  }}
                  onClick={(e) => onSelectAsset(asset, e)}
                  onDoubleClick={() =>
                    asset.media_type === 'music' || asset.media_type === 'sfx'
                      ? onPlayAsset(asset)
                      : onOpenLightbox(asset)
                  }
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onContextMenu(asset, e.clientX, e.clientY);
                  }}
                  className={`group grid items-center gap-2 px-3 border-b border-white/[0.03] text-[12px] cursor-pointer transition-colors ${
                    isSelected ? 'bg-blue-600/20' : isCurrent ? 'bg-blue-500/10' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <div
                    title="拖进剪映 / PR / Finder"
                    className="flex items-center justify-center opacity-30 group-hover:opacity-80 cursor-grab"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (asset.media_type === 'music' || asset.media_type === 'sfx') onPlayAsset(asset);
                      else onOpenLightbox(asset);
                    }}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                      isCurrentPlaying
                        ? 'bg-blue-500 text-white'
                        : isBrokenAudio
                        ? 'bg-rose-500/20 text-rose-400'
                        : 'bg-white/[0.07] hover:bg-blue-600 hover:text-white'
                    }`}
                  >
                    {isBrokenAudio ? (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    ) : asset.media_type === 'image' ? (
                      <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                    ) : asset.media_type === 'video' ? (
                      <Video className="w-3.5 h-3.5 text-purple-400" />
                    ) : asset.media_type === 'pdf' ? (
                      <FileText className="w-3.5 h-3.5 text-rose-400" />
                    ) : isCurrentPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    )}
                  </button>

                  <div className="min-w-0">
                    <div className="font-medium truncate leading-snug flex items-center gap-1.5" title={asset.name}>
                      <span className="truncate">{asset.name}</span>
                      {isBrokenAudio && (
                        <span className="shrink-0 text-[9px] px-1 rounded bg-rose-500/20 text-rose-400">无效文件</span>
                      )}
                      {!isBrokenAudio && (asset.media_type === 'music' || asset.media_type === 'sfx') && isHiResAudio(asset) && (
                        <span className="shrink-0 text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold">
                          Hi-Res
                        </span>
                      )}
                      {!isBrokenAudio &&
                        (asset.media_type === 'music' || asset.media_type === 'sfx') &&
                        !isHiResAudio(asset) &&
                        isLosslessAudio(asset) && (
                          <span className="shrink-0 text-[9px] px-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                            无损
                          </span>
                        )}
                      {asset.media_type === 'video' && asset.hdr_type && (
                        <span className="shrink-0 text-[9px] px-1 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                          {asset.hdr_type}
                        </span>
                      )}
                      {asset.media_type === 'video' && asset.width >= 3840 && (
                        <span className="shrink-0 text-[9px] px-1 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                          4K
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] opacity-50 truncate">
                      {asset.audio_codec || asset.video_codec || asset.ext.toUpperCase()}
                      {asset.bit_depth && isLosslessAudio(asset) ? ` · ${formatBitDepth(asset.bit_depth)}` : ''}
                      {asset.sample_rate ? ` · ${formatSampleRate(asset.sample_rate)}` : ''}
                      {asset.bitrate ? ` · ${asset.bitrate}kbps` : ''}
                      {asset.bpm ? ` · ${asset.bpm} BPM` : ''}
                      {asset.width ? ` · ${asset.width}×${asset.height}` : ''}
                      {asset.fps ? ` · ${asset.fps}fps` : ''}
                    </div>
                  </div>

                  <div className="flex items-center overflow-hidden">
                    {asset.media_type === 'music' || asset.media_type === 'sfx' ? (
                      <MiniWaveform waveformJson={asset.waveform_json} active={isCurrent} />
                    ) : asset.media_type === 'image' || asset.thumbnail_path ? (
                      <img
                        src={window.eagle.mediaUrl(asset.thumbnail_path || asset.path)}
                        alt=""
                        className="w-12 h-8 object-cover rounded border border-white/10"
                        loading="lazy"
                      />
                    ) : (
                      <span className="text-[10px] opacity-40">{asset.ext.toUpperCase()}</span>
                    )}
                  </div>

                  {/* Draggable horizontal tag strip */}
                  <div className="min-w-0 overflow-hidden">
                    <DraggableTagStrip tags={asset.tags} />
                  </div>

                  {/* Editable Clip Notes column */}
                  <div className="min-w-0 overflow-hidden">
                    <InlineNotesCell assetId={asset.id} notes={asset.notes} onSave={onUpdateNotes} />
                  </div>

                  <div className="text-right opacity-65 tabular-nums text-[11px]">{formatDuration(asset.duration)}</div>

                  <div className="flex items-center justify-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRateAsset(asset, asset.rating === star ? 0 : star);
                        }}
                        className="p-0.5"
                      >
                        <Star
                          className={`w-3 h-3 ${
                            star <= asset.rating ? 'text-amber-400 fill-amber-400' : 'opacity-25 hover:opacity-70'
                          }`}
                        />
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(asset);
                    }}
                    className="flex items-center justify-center p-1"
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        asset.is_favorite ? 'text-rose-500 fill-rose-500' : 'opacity-30 hover:opacity-80'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
