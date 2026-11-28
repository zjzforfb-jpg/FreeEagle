import React, { useEffect, useState } from 'react';
import {
  Copy,
  ExternalLink,
  Film,
  FolderPlus,
  FolderOpen,
  GripHorizontal,
  Heart,
  Maximize2,
  Music,
  Palette,
  Plus,
  RefreshCw,
  Star,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import type { Asset, Folder, Tag } from '../types';
import {
  formatBitDepth,
  formatChannels,
  formatDuration,
  formatFileSize,
  formatSampleRate,
  isHiResAudio,
  isLosslessAudio,
} from '../utils/format';

interface InspectorProps {
  asset: Asset | null;
  allTags: Tag[];
  folders: Folder[];
  mpvAvailable?: boolean;
  getCurrentPlaybackTime?: () => number;
  onRate: (asset: Asset, rating: number) => void;
  onToggleFavorite: (asset: Asset) => void;
  onAddTag: (assetId: number, tagName: string) => void;
  onRemoveTag: (assetId: number, tagId: number) => void;
  onUpdateNotes: (assetId: number, notes: string) => void;
  onRenameAsset: (assetId: number, newName: string) => void;
  onAddToFolder: (assetId: number, folderId: number) => void;
  onOpenLightbox: (asset: Asset) => void;
  onOpenMpvCinema?: (asset: Asset) => void;
  onReprobeMeta?: (assetId: number) => void;
  onToast: (msg: string) => void;
}

export const Inspector: React.FC<InspectorProps> = ({
  asset,
  allTags,
  folders,
  mpvAvailable,
  getCurrentPlaybackTime,
  onRate,
  onToggleFavorite,
  onAddTag,
  onRemoveTag,
  onUpdateNotes,
  onRenameAsset,
  onAddToFolder,
  onOpenLightbox,
  onOpenMpvCinema,
  onReprobeMeta,
  onToast,
}) => {
  const [newTag, setNewTag] = useState('');
  const [notes, setNotes] = useState('');
  const [nameInput, setNameInput] = useState('');

  useEffect(() => {
    setNotes(asset?.notes || '');
    setNameInput(asset?.name || '');
  }, [asset?.id, asset?.notes, asset?.name]);

  if (!asset) {
    return (
      <aside
        className="w-[288px] shrink-0 border-l flex flex-col items-center justify-center p-6 text-center opacity-55"
        style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
      >
        <Music className="w-8 h-8 mb-3 opacity-35" />
        <div className="text-[12px]">选中素材查看详情</div>
        <div className="text-[11px] mt-1.5 opacity-75 leading-relaxed">
          按住拖入剪映 / PR / Finder
          <br />
          ⌘C 复制文件 · ⌘V 粘贴截图 · T 快速打标
        </div>
      </aside>
    );
  }

  const assetTagIds = new Set(asset.tags.map((t) => t.id));
  const BGM_GROUPS = new Set(['情绪', '场景', '节奏', '风格', '歌单', 'AI风格', '自定义']);
  const SFX_GROUPS = new Set(['音效分类', 'Eagle标签', 'Eagle库', '分类', '类型', '自定义']);
  const suggestedTags = allTags
    .filter((t) => {
      if (assetTagIds.has(t.id)) return false;
      if (asset.media_type === 'music') {
        if (/表情包|搞笑|配音|文案|音效/.test(t.name) || t.group_name === 'Eagle库' || t.group_name === '分类') {
          return false;
        }
        return BGM_GROUPS.has(t.group_name) || allTags.length <= 15;
      }
      if (asset.media_type === 'sfx') {
        return SFX_GROUPS.has(t.group_name);
      }
      return true;
    })
    .slice(0, 8);
  const colors: string[] = (() => {
    try {
      return asset.colors_json ? JSON.parse(asset.colors_json) : [];
    } catch {
      return [];
    }
  })();

  const handleTagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTag.trim();
    if (!trimmed) return;
    onAddTag(asset.id, trimmed);
    setNewTag('');
  };

  return (
    <aside
      className="w-[288px] shrink-0 border-l flex flex-col h-full overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
    >
      {/* Preview Card */}
      <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div
          draggable
          onDragStart={(e) => {
            e.preventDefault();
            window.eagle.startDrag(asset.path);
          }}
          title="按住直接拖到剪映 / Premiere / Final Cut Pro"
          className="rounded-xl border border-white/10 p-3.5 mb-3 cursor-grab active:cursor-grabbing hover:border-blue-500/50 transition-colors"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          {(asset.media_type === 'image' || asset.thumbnail_path) && (
            <div className="relative mb-2.5 rounded-lg overflow-hidden bg-black/40 aspect-video group">
              <img
                src={window.eagle.mediaUrl(asset.thumbnail_path || asset.path)}
                alt={asset.name}
                className="w-full h-full object-cover"
              />
              <button
                onClick={() => onOpenLightbox(asset)}
                className="absolute bottom-1.5 right-1.5 px-2 py-1 rounded bg-black/70 text-white text-[10px] flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <Maximize2 className="w-3 h-3" />
                大图预览
              </button>
            </div>
          )}

          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">
                {asset.ext.toUpperCase()}
              </span>
              {(asset.media_type === 'music' || asset.media_type === 'sfx') && isHiResAudio(asset) && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Hi-Res
                </span>
              )}
              {(asset.media_type === 'music' || asset.media_type === 'sfx') &&
                !isHiResAudio(asset) &&
                isLosslessAudio(asset) && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                    无损
                  </span>
                )}
              {asset.media_type === 'video' && asset.hdr_type && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                  {asset.hdr_type}
                </span>
              )}
              {asset.media_type === 'video' && asset.width >= 3840 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">4K</span>
              )}
            </div>
            <span className="flex items-center gap-1 text-[10px] opacity-60 shrink-0">
              <GripHorizontal className="w-3.5 h-3.5" />
              拖入剪辑软件
            </span>
          </div>

          {asset.media_type === 'video' && mpvAvailable && onOpenMpvCinema && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenMpvCinema(asset);
              }}
              className="w-full mb-2 py-1.5 px-2.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/30 text-purple-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Film className="w-3.5 h-3.5" />
              mpv 影院级硬解播放
            </button>
          )}

          <input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onBlur={() => {
              if (nameInput.trim() && nameInput.trim() !== asset.name) {
                onRenameAsset(asset.id, nameInput.trim());
              }
            }}
            className="w-full bg-transparent text-[13px] font-semibold leading-snug focus:outline-none focus:bg-white/5 rounded px-1 -mx-1"
          />
          <div className="text-[11px] opacity-55 mt-1 truncate">{asset.folder_name}</div>
        </div>

        {/* Dominant Color Palette (Eagle signature) */}
        {colors.length > 0 && (
          <div className="mb-3">
            <div className="text-[10px] opacity-55 mb-1.5 flex items-center gap-1">
              <Palette className="w-3 h-3" />
              主色调（点击复制 HEX）
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {colors.map((hex) => (
                <button
                  key={hex}
                  onClick={() => {
                    window.eagle.copyText(hex);
                    onToast(`已复制色值 ${hex}`);
                  }}
                  className="h-5 rounded border border-white/15 hover:scale-105 transition-transform"
                  style={{ backgroundColor: hex }}
                  title={hex}
                />
              ))}
            </div>
          </div>
        )}

        {/* Rating & Favorite */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                onClick={() => onRate(asset, asset.rating === star ? 0 : star)}
                className="p-0.5 hover:scale-110 transition-transform"
              >
                <Star
                  className={`w-4 h-4 ${
                    star <= asset.rating ? 'text-amber-400 fill-amber-400' : 'opacity-25 hover:opacity-70'
                  }`}
                />
              </button>
            ))}
          </div>

          <button
            onClick={() => onToggleFavorite(asset)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
              asset.is_favorite
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                : 'border-white/10 opacity-70 hover:opacity-100'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${asset.is_favorite ? 'fill-rose-500 text-rose-500' : ''}`} />
            {asset.is_favorite ? '已收藏' : '收藏'}
          </button>
        </div>
      </div>

      {/* Tags */}
      <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="text-[11px] font-medium opacity-65 mb-2 flex items-center gap-1.5">
          <TagIcon className="w-3.5 h-3.5" />
          标签
        </div>

        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {asset.tags.map((tag) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-blue-500/15 text-blue-300 border border-blue-500/25"
            >
              <span>{tag.name}</span>
              <button onClick={() => onRemoveTag(asset.id, tag.id)} className="hover:text-white">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {asset.tags.length === 0 && <span className="text-[11px] opacity-45">暂无标签</span>}
        </div>

        <form onSubmit={handleTagSubmit} className="flex items-center gap-1.5">
          <input
            type="text"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            placeholder="输入标签回车添加..."
            className="flex-1 border border-white/10 rounded-md px-2.5 py-1 text-[12px] focus:outline-none focus:border-blue-500/60"
            style={{ backgroundColor: 'var(--bg-input)' }}
          />
          <button type="submit" className="p-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white">
            <Plus className="w-3.5 h-3.5" />
          </button>
        </form>

        {suggestedTags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {suggestedTags.map((t) => (
              <button
                key={t.id}
                onClick={() => onAddTag(asset.id, t.name)}
                className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/15 opacity-70 hover:opacity-100"
              >
                + {t.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Multi-Folder Assignment (Eagle signature: 1 asset in multiple folders) */}
      <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="text-[11px] font-medium opacity-65 mb-2 flex items-center gap-1.5">
          <FolderPlus className="w-3.5 h-3.5" />
          同时归入文件夹（一物多夹）
        </div>
        <select
          defaultValue=""
          onChange={(e) => {
            const fid = Number(e.target.value);
            if (fid) {
              onAddToFolder(asset.id, fid);
              e.target.value = '';
            }
          }}
          className="w-full rounded-md px-2.5 py-1.5 text-[11px] border border-white/10 focus:outline-none"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <option value="">+ 添加到其他文件夹...</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.display_name}
            </option>
          ))}
        </select>
      </div>

      {/* Notes */}
      <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-medium opacity-65">剪辑备注</span>
          {getCurrentPlaybackTime && (asset.media_type === 'music' || asset.media_type === 'sfx') && (
            <button
              onClick={() => {
                const t = getCurrentPlaybackTime();
                const stamp = `[${formatDuration(t)}] `;
                const next = notes ? `${notes.trimEnd()} ${stamp}` : stamp;
                setNotes(next);
                onUpdateNotes(asset.id, next);
              }}
              title="把当前播放器时间点插入备注"
              className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 hover:bg-blue-500/25"
            >
              + 插入当前时间
            </button>
          )}
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => onUpdateNotes(asset.id, notes)}
          rows={3}
          placeholder="记录高潮时间点、适合镜头..."
          className="w-full border border-white/10 rounded-lg p-2.5 text-[12px] focus:outline-none focus:border-blue-500/60 resize-none"
          style={{ backgroundColor: 'var(--bg-input)' }}
        />
      </div>

      {/* File Meta & Actions */}
      <div className="p-4 space-y-2 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="opacity-65 font-medium">文件信息</span>
          {onReprobeMeta && (asset.media_type === 'music' || asset.media_type === 'sfx' || asset.media_type === 'video') && (
            <button
              onClick={() => onReprobeMeta(asset.id)}
              title="使用 ffprobe 重新深度探测采样率 / 位深 / 编码 / HDR 参数"
              className="text-[10px] opacity-60 hover:opacity-100 flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/10"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              刷新规格
            </button>
          )}
        </div>
        <div className="flex justify-between">
          <span className="opacity-55">时长</span>
          <span className="tabular-nums">{formatDuration(asset.duration)}</span>
        </div>
        <div className="flex justify-between">
          <span className="opacity-55">大小</span>
          <span className="tabular-nums">{formatFileSize(asset.size)}</span>
        </div>
        {asset.width > 0 && (
          <div className="flex justify-between">
            <span className="opacity-55">分辨率</span>
            <span className="tabular-nums">
              {asset.width} × {asset.height}
            </span>
          </div>
        )}
        {asset.video_codec && (
          <div className="flex justify-between">
            <span className="opacity-55">视频编码</span>
            <span className="tabular-nums">
              {asset.video_codec}
              {asset.fps > 0 ? ` · ${asset.fps} fps` : ''}
            </span>
          </div>
        )}
        {asset.hdr_type && (
          <div className="flex justify-between">
            <span className="opacity-55">动态范围</span>
            <span className="text-purple-300 font-medium">{asset.hdr_type}</span>
          </div>
        )}
        {asset.audio_codec && (
          <div className="flex justify-between">
            <span className="opacity-55">音频编码</span>
            <span className="tabular-nums">{asset.audio_codec}</span>
          </div>
        )}
        {asset.sample_rate > 0 && (
          <div className="flex justify-between">
            <span className="opacity-55">采样率</span>
            <span className={`tabular-nums ${asset.sample_rate > 48000 ? 'text-amber-300 font-medium' : ''}`}>
              {formatSampleRate(asset.sample_rate)}
            </span>
          </div>
        )}
        {asset.bit_depth > 0 && isLosslessAudio(asset) && (
          <div className="flex justify-between">
            <span className="opacity-55">位深</span>
            <span className={`tabular-nums ${asset.bit_depth >= 24 ? 'text-amber-300 font-medium' : ''}`}>
              {formatBitDepth(asset.bit_depth)}
            </span>
          </div>
        )}
        {asset.channels > 0 && (
          <div className="flex justify-between">
            <span className="opacity-55">声道</span>
            <span>{formatChannels(asset.channels, asset.channel_layout)}</span>
          </div>
        )}
        {asset.bitrate > 0 && (
          <div className="flex justify-between">
            <span className="opacity-55">码率</span>
            <span className="tabular-nums">{asset.bitrate} kbps</span>
          </div>
        )}
        <div className="pt-1">
          <div className="text-[10px] opacity-55 break-all p-2 rounded border border-white/5" style={{ backgroundColor: 'var(--bg-input)' }}>
            {asset.path}
          </div>
        </div>

        <div className="pt-2 grid grid-cols-3 gap-1.5">
          <button
            onClick={async () => {
              await window.eagle.copyFileToClipboard(asset.path);
              onToast('已复制文件（可直接 ⌘V 粘贴到剪映/Finder）');
            }}
            className="py-1.5 px-2 rounded-lg bg-white/[0.07] hover:bg-white/15 flex items-center justify-center gap-1"
            title="复制文件本身 (⌘C)"
          >
            <Copy className="w-3.5 h-3.5" />
            复制
          </button>
          <button
            onClick={() => window.eagle.showInFinder(asset.path)}
            className="py-1.5 px-2 rounded-lg bg-white/[0.07] hover:bg-white/15 flex items-center justify-center gap-1"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Finder
          </button>
          <button
            onClick={() => window.eagle.openExternalPath(asset.path)}
            className="py-1.5 px-2 rounded-lg bg-white/[0.07] hover:bg-white/15 flex items-center justify-center gap-1"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            打开
          </button>
        </div>
      </div>
    </aside>
  );
};
