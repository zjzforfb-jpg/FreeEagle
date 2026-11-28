import React from 'react';
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Clock,
  Command,
  Filter,
  LayoutGrid,
  List,
  Minimize2,
  PanelLeft,
  PanelRight,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { AssetQuery } from '../types';

interface TopBarProps {
  title: string;
  subtitle?: string;
  search: string;
  onSearchChange: (val: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  showFilterBar: boolean;
  activeFilterCount: number;
  onToggleFilterBar: () => void;
  durationRange: NonNullable<AssetQuery['durationRange']>;
  onDurationRangeChange: (val: NonNullable<AssetQuery['durationRange']>) => void;
  minRating: number;
  onMinRatingChange: (val: number) => void;
  sortBy: NonNullable<AssetQuery['sortBy']>;
  onSortByChange: (val: NonNullable<AssetQuery['sortBy']>) => void;
  sortOrder: NonNullable<AssetQuery['sortOrder']>;
  onToggleSortOrder: () => void;
  viewMode: 'list' | 'grid';
  onViewModeChange: (mode: 'list' | 'grid') => void;
  cardSize: number;
  onCardSizeChange: (size: number) => void;
  onOpenQuickJump: () => void;
  showSidebar: boolean;
  onToggleSidebar: () => void;
  showInspector: boolean;
  onToggleInspector: () => void;
  onMinimizeToTray?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  title,
  subtitle,
  search,
  onSearchChange,
  searchInputRef,
  showFilterBar,
  activeFilterCount,
  onToggleFilterBar,
  durationRange,
  onDurationRangeChange,
  minRating,
  onMinRatingChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onToggleSortOrder,
  viewMode,
  onViewModeChange,
  cardSize,
  onCardSizeChange,
  onOpenQuickJump,
  showSidebar,
  onToggleSidebar,
  showInspector,
  onToggleInspector,
  onMinimizeToTray,
}) => {
  return (
    <header
      className={`h-11 drag-region border-b flex items-center justify-between gap-2 shrink-0 min-w-0 ${
        showSidebar ? 'px-3' : 'pl-20 pr-3'
      }`}
      style={{ backgroundColor: 'var(--bg-topbar)', borderColor: 'var(--border-subtle)' }}
    >
      {/* Left: Sidebar toggle + Title */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          onClick={onToggleSidebar}
          title={showSidebar ? '收起左侧栏' : '展开左侧栏'}
          className={`no-drag p-1 rounded-md hover:bg-white/10 shrink-0 ${
            !showSidebar ? 'text-blue-400 bg-blue-500/15' : 'opacity-65 hover:opacity-100'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <h1 className="text-[13px] font-semibold truncate">{title}</h1>
        {subtitle && (
          <span className="text-[11px] opacity-50 shrink-0 whitespace-nowrap hidden md:inline">{subtitle}</span>
        )}
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-1.5 no-drag shrink-0">
        {/* Quick Jump (⌘J) */}
        <button
          onClick={onOpenQuickJump}
          title="快速跳转文件夹或标签 (⌘J)"
          className="px-2 py-1 rounded-md border border-white/10 text-[11px] opacity-75 hover:opacity-100 flex items-center gap-1 whitespace-nowrap shrink-0"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <Command className="w-3 h-3" />
          <span>J</span>
        </button>

        {/* Search box */}
        <div className="relative w-36 md:w-44 xl:w-60 shrink-0">
          <Search className="w-3.5 h-3.5 opacity-45 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索名称/标签/备注 (⌘F)"
            className="w-full border border-white/10 rounded-md pl-8 pr-6 py-1 text-[12px] focus:outline-none focus:border-blue-500/60"
            style={{ backgroundColor: 'var(--bg-input)' }}
          />
          {search && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Advanced Filter toggle */}
        <button
          onClick={onToggleFilterBar}
          title="展开/收起多维高级筛选（多标签 AND/OR/NOT、颜色、格式、比例）"
          className={`px-2 py-1 rounded-md border text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
            showFilterBar || activeFilterCount > 0
              ? 'bg-blue-600/20 border-blue-500/40 text-blue-400'
              : 'border-white/10 opacity-75 hover:opacity-100'
          }`}
          style={!showFilterBar && activeFilterCount === 0 ? { backgroundColor: 'var(--bg-input)' } : undefined}
        >
          <Filter className="w-3 h-3" />
          <span>筛选</span>
          {activeFilterCount > 0 && (
            <span className="px-1 rounded-full bg-blue-500 text-white text-[10px] leading-tight">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Duration */}
        <div
          className="hidden xl:flex items-center border border-white/10 rounded-md px-2 py-1 text-[11px] gap-1 whitespace-nowrap shrink-0"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <Clock className="w-3 h-3 opacity-50" />
          <select
            value={durationRange}
            onChange={(e) => onDurationRangeChange(e.target.value as NonNullable<AssetQuery['durationRange']>)}
            className="bg-transparent focus:outline-none cursor-pointer"
          >
            <option value="all">全部时长</option>
            <option value="short">&lt; 1 分钟</option>
            <option value="medium">1 - 3 分钟</option>
            <option value="long">&gt; 3 分钟</option>
          </select>
        </div>

        {/* Rating */}
        <div
          className="flex items-center border border-white/10 rounded-md px-2 py-1 text-[11px] gap-1 whitespace-nowrap shrink-0"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <Star className="w-3 h-3 text-amber-400" />
          <select
            value={minRating}
            onChange={(e) => onMinRatingChange(Number(e.target.value))}
            className="bg-transparent focus:outline-none cursor-pointer"
          >
            <option value={0}>星级</option>
            <option value={1}>1★+</option>
            <option value={3}>3★+</option>
            <option value={4}>4★+</option>
            <option value={5}>仅5★</option>
          </select>
        </div>

        {/* Sort */}
        <div
          className="flex items-center border border-white/10 rounded-md px-2 py-1 text-[11px] gap-1 whitespace-nowrap shrink-0"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <select
            value={sortBy}
            onChange={(e) => onSortByChange(e.target.value as NonNullable<AssetQuery['sortBy']>)}
            className="bg-transparent focus:outline-none cursor-pointer"
          >
            <option value="name">名称</option>
            <option value="duration">时长</option>
            <option value="rating">星级</option>
            <option value="size">大小</option>
          </select>
          <button onClick={onToggleSortOrder} className="opacity-70 hover:opacity-100">
            {sortOrder === 'asc' ? <ArrowDownAZ className="w-3.5 h-3.5" /> : <ArrowUpAZ className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Grid card size slider */}
        {viewMode === 'grid' && (
          <input
            type="range"
            min={160}
            max={340}
            step={10}
            value={cardSize}
            onChange={(e) => onCardSizeChange(Number(e.target.value))}
            title="缩放网格卡片尺寸"
            className="w-16 accent-blue-500 cursor-pointer shrink-0"
          />
        )}

        {/* View switcher */}
        <div
          className="flex items-center border border-white/10 rounded-md p-0.5 shrink-0"
          style={{ backgroundColor: 'var(--bg-input)' }}
        >
          <button
            onClick={() => onViewModeChange('list')}
            title="列表视图"
            className={`p-1 rounded ${viewMode === 'list' ? 'bg-blue-600/30 text-blue-400' : 'opacity-50 hover:opacity-100'}`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onViewModeChange('grid')}
            title="网格视图"
            className={`p-1 rounded ${viewMode === 'grid' ? 'bg-blue-600/30 text-blue-400' : 'opacity-50 hover:opacity-100'}`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Inspector toggle */}
        <button
          onClick={onToggleInspector}
          title={showInspector ? '收起右侧详情栏' : '展开右侧详情栏'}
          className={`p-1 rounded-md hover:bg-white/10 shrink-0 ${
            !showInspector ? 'text-blue-400 bg-blue-500/15' : 'opacity-65 hover:opacity-100'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>

        {onMinimizeToTray && (
          <button
            onClick={onMinimizeToTray}
            title="收起到顶部状态栏（后台继续播放）"
            className="p-1 rounded-md hover:bg-white/10 opacity-65 hover:opacity-100 shrink-0"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </header>
  );
};
