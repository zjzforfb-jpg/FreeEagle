import React from 'react';
import { Palette, RotateCcw, Sparkles, Tag as TagIcon, X } from 'lucide-react';
import type { AssetQuery, Tag } from '../types';

const EAGLE_COLORS = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ffffff',
  '#71717a',
  '#18181b',
];

interface FilterBarProps {
  tags: Tag[];
  extensions: string[];
  selectedTagIds: number[];
  excludeTagIds: number[];
  tagMode: 'AND' | 'OR';
  ext: string;
  colorHex: string;
  aspectRatio: NonNullable<AssetQuery['aspectRatio']>;
  qualityFilter: NonNullable<AssetQuery['qualityFilter']>;
  onToggleTagId: (id: number, exclude?: boolean) => void;
  onTagModeChange: (mode: 'AND' | 'OR') => void;
  onExtChange: (ext: string) => void;
  onColorHexChange: (hex: string) => void;
  onAspectRatioChange: (ar: NonNullable<AssetQuery['aspectRatio']>) => void;
  onQualityFilterChange: (q: NonNullable<AssetQuery['qualityFilter']>) => void;
  onReset: () => void;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  tags,
  extensions,
  selectedTagIds,
  excludeTagIds,
  tagMode,
  ext,
  colorHex,
  aspectRatio,
  qualityFilter,
  onToggleTagId,
  onTagModeChange,
  onExtChange,
  onColorHexChange,
  onAspectRatioChange,
  onQualityFilterChange,
  onReset,
}) => {
  return (
    <div
      className="px-4 py-2.5 border-b flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] shrink-0"
      style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
    >
      {/* Multi-tag AND / OR / NOT */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="flex items-center gap-1 opacity-60">
          <TagIcon className="w-3 h-3" />
          多标签:
        </span>
        <button
          onClick={() => onTagModeChange(tagMode === 'AND' ? 'OR' : 'AND')}
          className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 font-semibold"
          title="切换多标签逻辑：AND 同时满足 / OR 任一满足"
        >
          {tagMode}
        </button>
        {tags.slice(0, 12).map((t) => {
          const isIncluded = selectedTagIds.includes(t.id);
          const isExcluded = excludeTagIds.includes(t.id);
          return (
            <button
              key={t.id}
              onClick={(e) => onToggleTagId(t.id, e.altKey)}
              title="点击包含，Option+点击排除 (NOT)"
              className={`px-2 py-0.5 rounded-full border transition-colors ${
                isIncluded
                  ? 'bg-blue-600 text-white border-blue-500'
                  : isExcluded
                  ? 'bg-rose-600/30 text-rose-300 border-rose-500/50 line-through'
                  : 'border-white/10 opacity-75 hover:opacity-100'
              }`}
            >
              {t.name}
            </button>
          );
        })}
      </div>

      {/* Format / Extension */}
      <div className="flex items-center gap-1.5">
        <span className="opacity-60">格式:</span>
        <select
          value={ext}
          onChange={(e) => onExtChange(e.target.value)}
          className="rounded px-2 py-0.5 border border-white/10 focus:outline-none"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <option value="all">全部格式</option>
          {extensions.map((e) => (
            <option key={e} value={e}>
              .{e.toUpperCase()}
            </option>
          ))}
        </select>
      </div>

      {/* Aspect ratio (Video/Image) */}
      <div className="flex items-center gap-1.5">
        <span className="opacity-60">比例:</span>
        <select
          value={aspectRatio}
          onChange={(e) => onAspectRatioChange(e.target.value as NonNullable<AssetQuery['aspectRatio']>)}
          className="rounded px-2 py-0.5 border border-white/10 focus:outline-none"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <option value="all">全部</option>
          <option value="landscape">横屏 (16:9)</option>
          <option value="portrait">竖屏 (9:16)</option>
          <option value="square">方形 (1:1)</option>
        </select>
      </div>

      {/* Quality (Hi-Res / Lossless / 4K / HDR) */}
      <div className="flex items-center gap-1.5">
        <span className="flex items-center gap-1 opacity-60">
          <Sparkles className="w-3 h-3 text-amber-400" />
          品质:
        </span>
        <select
          value={qualityFilter}
          onChange={(e) => onQualityFilterChange(e.target.value as NonNullable<AssetQuery['qualityFilter']>)}
          className="rounded px-2 py-0.5 border border-white/10 focus:outline-none"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <option value="all">全部品质</option>
          <option value="hires">Hi-Res (&gt;48kHz / 24bit)</option>
          <option value="lossless">无损音频 (FLAC/WAV/DSD)</option>
          <option value="4k">4K 超清视频</option>
          <option value="hdr">HDR / Dolby Vision</option>
        </select>
      </div>

      {/* Eagle Color Picker */}
      <div className="flex items-center gap-1.5">
        <span className="flex items-center gap-1 opacity-60">
          <Palette className="w-3 h-3" />
          颜色:
        </span>
        <div className="flex items-center gap-1">
          {EAGLE_COLORS.map((hex) => (
            <button
              key={hex}
              onClick={() => onColorHexChange(colorHex === hex ? '' : hex)}
              className={`w-3.5 h-3.5 rounded-full border transition-transform ${
                colorHex === hex ? 'scale-125 ring-2 ring-blue-400 border-white' : 'border-white/20 hover:scale-110'
              }`}
              style={{ backgroundColor: hex }}
              title={`按主色调 ${hex} 筛选`}
            />
          ))}
          {colorHex && (
            <button onClick={() => onColorHexChange('')} className="ml-1 opacity-60 hover:opacity-100">
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Reset */}
      <button
        onClick={onReset}
        className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/10 opacity-70 hover:opacity-100"
      >
        <RotateCcw className="w-3 h-3" />
        重置筛选
      </button>
    </div>
  );
};
