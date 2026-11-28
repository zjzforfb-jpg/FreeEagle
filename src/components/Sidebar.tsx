import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  Eye,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Layers,
  Music,
  Package,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Shuffle,
  Sparkles,
  Star,
  Tag as TagIcon,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import type { AppStats, Folder, Library, MediaType, SmartFolder, Tag, ThemeId } from '../types';

export type NavSection =
  | { type: 'all' }
  | { type: 'recent' }
  | { type: 'random' }
  | { type: 'favorites' }
  | { type: 'untagged' }
  | { type: 'trash' }
  | { type: 'smart'; smartFolderId: number }
  | { type: 'folder'; folderId: number }
  | { type: 'tag'; tagId: number };

const THEMES: Array<{ id: ThemeId; label: string; dot: string }> = [
  { id: 'dark-gray', label: '深灰 (Eagle默认)', dot: '#1c1e22' },
  { id: 'pure-black', label: '纯黑 OLED', dot: '#09090b' },
  { id: 'blue-gray', label: '蓝灰专业', dot: '#192231' },
  { id: 'warm-dark', label: '暖暗护眼', dot: '#231f1d' },
  { id: 'light', label: '明亮浅色', dot: '#f3f4f6' },
];

interface SidebarProps {
  libraries: Library[];
  folders: Folder[];
  smartFolders: SmartFolder[];
  tags: Tag[];
  stats: AppStats;
  activeNav: NavSection;
  mediaTypeFilter: MediaType | 'all';
  theme: ThemeId;
  onChangeTheme: (theme: ThemeId) => void;
  onSelectNav: (nav: NavSection) => void;
  onSelectMediaType: (t: MediaType | 'all') => void;
  onAddLibrary: (type: MediaType) => void;
  onImportEagleLibrary: () => void;
  onToggleAutoWatch: (libraryId: number, current: number) => void;
  onRefreshLibrary: (libraryId: number) => void;
  onCreateVirtualFolder: () => void;
  onCreateSmartFolder: () => void;
  onEditSmartFolder: (sf: SmartFolder) => void;
  onDeleteSmartFolder: (id: number) => void;
  onOpenTagManager: () => void;
  onOpenHealthCheck: () => void;
  onOpenAiTagger: () => void;
  onOpenSettings: () => void;
  defaultFoldersExpanded?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  libraries,
  folders,
  smartFolders,
  tags,
  stats,
  activeNav,
  mediaTypeFilter,
  theme,
  onChangeTheme,
  onSelectNav,
  onSelectMediaType,
  onAddLibrary,
  onImportEagleLibrary,
  onToggleAutoWatch,
  onRefreshLibrary,
  onCreateVirtualFolder,
  onCreateSmartFolder,
  onEditSmartFolder,
  onDeleteSmartFolder,
  onOpenTagManager,
  onOpenHealthCheck,
  onOpenAiTagger,
  onOpenSettings,
  defaultFoldersExpanded = false,
}) => {
  const [tagFilter, setTagFilter] = useState('');
  const [folderFilter, setFolderFilter] = useState('');
  const [foldersExpanded, setFoldersExpanded] = useState(defaultFoldersExpanded);
  useEffect(() => {
    setFoldersExpanded(defaultFoldersExpanded);
  }, [defaultFoldersExpanded]);
  const [smartExpanded, setSmartExpanded] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);

  const filteredTags = useMemo(() => {
    const kw = tagFilter.trim().toLowerCase();
    if (!kw) return tags;
    return tags.filter((t) => t.name.toLowerCase().includes(kw) || (t.group_name || '').toLowerCase().includes(kw));
  }, [tags, tagFilter]);

  const filteredFolders = useMemo(() => {
    const kw = folderFilter.trim().toLowerCase();
    if (!kw) return folders;
    return folders.filter((f) => f.display_name.toLowerCase().includes(kw));
  }, [folders, folderFilter]);

  const mediaTabs: Array<{ id: MediaType | 'all'; label: string; icon: React.ReactNode; count: number }> = [
    { id: 'all', label: '全部', icon: <Layers className="w-3.5 h-3.5" />, count: stats.totalAssets },
    { id: 'music', label: '音乐', icon: <Music className="w-3.5 h-3.5" />, count: stats.music },
    { id: 'sfx', label: '音效', icon: <Volume2 className="w-3.5 h-3.5" />, count: stats.sfx },
    { id: 'video', label: '视频', icon: <Video className="w-3.5 h-3.5" />, count: stats.video },
    { id: 'image', label: '图片', icon: <ImageIcon className="w-3.5 h-3.5" />, count: stats.image },
    { id: 'pdf', label: '文档', icon: <FileText className="w-3.5 h-3.5" />, count: stats.pdf },
  ];

  const navBtn = (active: boolean) =>
    `w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] transition-colors ${
      active ? 'bg-blue-600/20 text-blue-400 font-medium' : 'opacity-80 hover:opacity-100 hover:bg-white/[0.06]'
    }`;

  return (
    <aside
      className="w-[274px] shrink-0 border-r flex flex-col h-full"
      style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
    >
      {/* macOS title bar */}
      <div
        className="h-11 drag-region flex items-center justify-between pl-20 pr-2.5 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]" />
          <span className="text-[13px] font-semibold tracking-wide">FreeEagle</span>
        </div>

        <div className="flex items-center gap-0.5 no-drag relative">
          <button
            onClick={onOpenSettings}
            title="偏好设置 (⌘,)"
            className="p-1.5 rounded-md opacity-70 hover:opacity-100 hover:bg-white/10"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setShowThemeMenu((v) => !v)}
            title="切换主题配色"
            className="p-1.5 rounded-md opacity-70 hover:opacity-100 hover:bg-white/10"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>

          {showThemeMenu && (
            <div
              className="absolute right-8 top-8 w-44 rounded-lg border border-white/15 shadow-2xl py-1 z-50 text-xs"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
              onMouseLeave={() => setShowThemeMenu(false)}
            >
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    onChangeTheme(t.id);
                    setShowThemeMenu(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-blue-600/20 ${
                    theme === t.id ? 'bg-blue-600/15 text-blue-400 font-medium' : ''
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-zinc-500/60 shrink-0"
                      style={{ backgroundColor: t.dot }}
                    />
                    {t.label}
                  </span>
                  {theme === t.id && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                </button>
              ))}
            </div>
          )}

          <button
            onClick={() => setShowAddMenu((v) => !v)}
            title="导入新目录或 Eagle 素材库"
            className="p-1.5 rounded-md opacity-70 hover:opacity-100 hover:bg-white/10"
          >
            <FolderPlus className="w-4 h-4" />
          </button>

          {showAddMenu && (
            <div
              className="absolute right-0 top-8 w-48 rounded-lg border border-white/15 shadow-2xl py-1 z-50 text-xs"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
              onMouseLeave={() => setShowAddMenu(false)}
            >
              <button
                onClick={() => {
                  setShowAddMenu(false);
                  onImportEagleLibrary();
                }}
                className="w-full text-left px-2.5 py-2 hover:bg-blue-600/25 flex items-center gap-2 text-blue-300 font-medium border-b border-white/10"
              >
                <Package className="w-3.5 h-3.5" />
                <span>导入 Eagle 素材库 (.library)</span>
              </button>
              <div className="px-2.5 py-1 text-[10px] opacity-55 uppercase">添加普通目录</div>
              {(['music', 'sfx', 'video', 'image'] as MediaType[]).map((mt) => (
                <button
                  key={mt}
                  onClick={() => {
                    setShowAddMenu(false);
                    onAddLibrary(mt);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-blue-600/25 flex items-center gap-2"
                >
                  {mt === 'music' && <Music className="w-3.5 h-3.5 text-blue-400" />}
                  {mt === 'sfx' && <Volume2 className="w-3.5 h-3.5 text-amber-400" />}
                  {mt === 'video' && <Video className="w-3.5 h-3.5 text-purple-400" />}
                  {mt === 'image' && <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />}
                  <span>
                    {mt === 'music' && '导入音乐目录'}
                    {mt === 'sfx' && '导入音效目录'}
                    {mt === 'video' && '导入视频目录'}
                    {mt === 'image' && '导入图片目录'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* System Smart Views */}
      <div className="px-2.5 pt-2 pb-1.5 space-y-0.5 shrink-0">
        <button onClick={() => onSelectNav({ type: 'all' })} className={navBtn(activeNav.type === 'all')}>
          <span className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5" />
            全部素材
          </span>
          <span className="text-[11px] opacity-50 tabular-nums">{stats.totalAssets}</span>
        </button>

        <div className="grid grid-cols-2 gap-0.5">
          <button onClick={() => onSelectNav({ type: 'recent' })} className={navBtn(activeNav.type === 'recent')}>
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              最近浏览
            </span>
            <span className="text-[10px] opacity-50">{stats.recent}</span>
          </button>

          <button onClick={() => onSelectNav({ type: 'random' })} className={navBtn(activeNav.type === 'random')}>
            <span className="flex items-center gap-1.5">
              <Shuffle className="w-3.5 h-3.5 text-violet-400" />
              随机探索
            </span>
          </button>

          <button onClick={() => onSelectNav({ type: 'favorites' })} className={navBtn(activeNav.type === 'favorites')}>
            <span className="flex items-center gap-1.5">
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              收藏夹
            </span>
            <span className="text-[10px] opacity-50">{stats.favorites}</span>
          </button>

          <button onClick={() => onSelectNav({ type: 'untagged' })} className={navBtn(activeNav.type === 'untagged')}>
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              未打标签
            </span>
            <span className="text-[10px] opacity-50">{stats.untagged}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-0.5 pt-0.5">
          <button
            onClick={onOpenAiTagger}
            className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/25 transition-colors"
            title="AI 自动分析音频风格并批量打标签"
          >
            <Bot className="w-3.5 h-3.5" />
            AI 自动打标
          </button>
          <button onClick={onOpenHealthCheck} className={navBtn(false)} title="体检：损坏文件清理 & 重复一键合并">
            <span className="flex items-center gap-1 text-[11px]">
              <ShieldAlert className="w-3 h-3 text-amber-400" />
              体检 / 查重
            </span>
            {stats.broken > 0 && <span className="text-[9px] text-rose-400">{stats.broken}</span>}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-0.5">
          <button onClick={onOpenTagManager} className={navBtn(false)} title="标签管理中心">
            <span className="flex items-center gap-1 text-[11px]">
              <TagIcon className="w-3 h-3 text-blue-400" />
              标签管理
            </span>
          </button>
          <button onClick={() => onSelectNav({ type: 'trash' })} className={navBtn(activeNav.type === 'trash')}>
            <span className="flex items-center gap-1 text-[11px]">
              <Trash2 className="w-3 h-3 text-rose-400" />
              回收站
            </span>
            {stats.trash > 0 && <span className="text-[10px] opacity-50">{stats.trash}</span>}
          </button>
        </div>
      </div>

      {/* Media Type Switcher */}
      <div className="px-2.5 pb-2 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="grid grid-cols-6 gap-0.5 p-1 rounded-lg" style={{ backgroundColor: 'var(--bg-input)' }}>
          {mediaTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => onSelectMediaType(tab.id)}
              title={`${tab.label} (${tab.count})`}
              className={`flex flex-col items-center justify-center py-1 rounded text-[10px] gap-0.5 transition-colors ${
                mediaTypeFilter === tab.id ? 'bg-blue-600/25 text-blue-400 font-medium' : 'opacity-55 hover:opacity-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Main Navigation: TAGS FIRST, Folders & Smart Folders collapsible */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3">
        {/* PRIMARY SECTION: Tags */}
        <div>
          <div className="flex items-center justify-between px-1 mb-1.5">
            <span className="text-[11px] font-semibold opacity-75 flex items-center gap-1.5">
              <TagIcon className="w-3.5 h-3.5 text-blue-400" />
              {mediaTypeFilter === 'all'
                ? '全部标签'
                : mediaTypeFilter === 'music'
                ? '音乐标签'
                : mediaTypeFilter === 'sfx'
                ? '音效标签'
                : mediaTypeFilter === 'video'
                ? '视频标签'
                : mediaTypeFilter === 'image'
                ? '图片标签'
                : '文档标签'}{' '}
              ({tags.length})
            </span>
            <button onClick={onOpenTagManager} className="text-[10px] text-blue-400 hover:underline">
              管理
            </button>
          </div>

          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 opacity-45 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              placeholder="快速搜标签（如 搞笑/航拍/Vlog）..."
              className="w-full border border-white/10 rounded-md pl-7 pr-2 py-1 text-[12px] focus:outline-none focus:border-blue-500/60"
              style={{ backgroundColor: 'var(--bg-input)' }}
            />
          </div>

          <div className="space-y-0.5">
            {filteredTags.slice(0, 80).map((tag) => {
              const isSelected = activeNav.type === 'tag' && activeNav.tagId === tag.id;
              return (
                <button
                  key={tag.id}
                  onClick={() => onSelectNav({ type: 'tag', tagId: tag.id })}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-left text-[12px] transition-colors ${
                    isSelected ? 'bg-blue-600/25 text-blue-300 font-medium' : 'opacity-85 hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: tag.color }} />
                    <span className="truncate">{tag.name}</span>
                    {tag.is_starred === 1 && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400 shrink-0" />}
                  </span>
                  <span className="text-[10px] opacity-55 tabular-nums shrink-0 ml-2">{tag.asset_count || 0}</span>
                </button>
              );
            })}
            {filteredTags.length === 0 && (
              <div className="text-[11px] opacity-45 text-center py-4">无匹配标签</div>
            )}
          </div>
        </div>

        {/* COLLAPSIBLE: Smart Folders */}
        <div className="pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center justify-between px-1 mb-1">
            <button
              onClick={() => setSmartExpanded((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-medium opacity-65 hover:opacity-100"
            >
              {smartExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              智能文件夹 ({smartFolders.length})
            </button>
            <button onClick={onCreateSmartFolder} title="新建智能文件夹" className="p-0.5 rounded hover:bg-white/10">
              <Plus className="w-3.5 h-3.5 opacity-70" />
            </button>
          </div>
          {smartExpanded && (
            <div className="space-y-0.5 mt-1">
              {smartFolders.map((sf) => {
                const active = activeNav.type === 'smart' && activeNav.smartFolderId === sf.id;
                return (
                  <div
                    key={sf.id}
                    onClick={() => onSelectNav({ type: 'smart', smartFolderId: sf.id })}
                    className={`group flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer text-[12px] ${
                      active ? 'bg-blue-600/25 text-blue-300 font-medium' : 'opacity-80 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: sf.color }} />
                      <span className="truncate">{sf.name}</span>
                    </span>
                    <span className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditSmartFolder(sf);
                        }}
                        className="p-0.5 hover:bg-white/15 rounded"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSmartFolder(sf.id);
                        }}
                        className="p-0.5 hover:bg-rose-500/25 text-rose-400 rounded"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* COLLAPSIBLE (Default Hidden): Folders & Libraries */}
        <div className="pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center justify-between px-1 mb-1">
            <button
              onClick={() => setFoldersExpanded((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-medium opacity-65 hover:opacity-100"
            >
              {foldersExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              文件夹 ({folders.length})
            </button>
            <button onClick={onCreateVirtualFolder} title="新建虚拟文件夹" className="p-0.5 rounded hover:bg-white/10">
              <Plus className="w-3.5 h-3.5 opacity-70" />
            </button>
          </div>

          {foldersExpanded && (
            <div className="mt-1.5 space-y-2">
              {libraries.length > 0 && (
                <div className="space-y-1 px-1">
                  {libraries.map((lib) => (
                    <div key={lib.id} className="flex items-center justify-between text-[10px] opacity-65">
                      <div className="flex items-center gap-1 min-w-0">
                        <HardDrive
                          className={`w-3 h-3 shrink-0 ${lib.is_online ? 'text-emerald-400' : 'text-rose-400'}`}
                        />
                        <span className="truncate" title={lib.path}>
                          {lib.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={() => onToggleAutoWatch(lib.id, lib.auto_watch)}
                          title={lib.auto_watch ? '实时监听已开启' : '开启实时监听'}
                          className={`p-0.5 rounded hover:bg-white/10 ${lib.auto_watch ? 'text-emerald-400' : 'opacity-45'}`}
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => onRefreshLibrary(lib.id)}
                          title="刷新目录结构"
                          className="p-0.5 rounded hover:bg-white/10"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="relative">
                <Search className="w-3 h-3 opacity-45 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                  placeholder="筛选文件夹..."
                  className="w-full border border-white/10 rounded-md pl-6 pr-2 py-1 text-[11px] focus:outline-none"
                  style={{ backgroundColor: 'var(--bg-input)' }}
                />
              </div>

              <div className="space-y-0.5">
                {filteredFolders.map((folder) => {
                  const isSelected = activeNav.type === 'folder' && activeNav.folderId === folder.id;
                  const isScanned = folder.scanned === 1;
                  return (
                    <button
                      key={folder.id}
                      onClick={() => onSelectNav({ type: 'folder', folderId: folder.id })}
                      title={`${folder.display_name}\n${folder.path}`}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-left text-[11px] transition-colors ${
                        isSelected ? 'bg-blue-600/25 text-blue-300 font-medium' : 'opacity-80 hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isSelected ? (
                          <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: folder.color || '#3b82f6' }} />
                        ) : (
                          <FolderIcon
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: isScanned || folder.is_virtual ? folder.color || '#3b82f6' : '#71717a' }}
                          />
                        )}
                        <span className="truncate">{folder.display_name}</span>
                      </div>
                      <span className="shrink-0 text-[10px] opacity-55 tabular-nums">
                        {isScanned || folder.is_virtual ? folder.asset_count ?? 0 : folder.file_count_preview}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
