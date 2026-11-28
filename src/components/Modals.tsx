import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CopyCheck,
  Folder as FolderIcon,
  Merge,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BrokenAssetInfo,
  DuplicateGroup,
  Folder,
  MediaType,
  SmartFolder,
  SmartFolderRules,
  Tag,
} from '../types';
import { formatDuration, formatFileSize } from '../utils/format';

/* ================= 1. Quick Jump Modal (⌘J) ================= */

export const QuickJumpModal: React.FC<{
  open: boolean;
  folders: Folder[];
  smartFolders: SmartFolder[];
  tags: Tag[];
  onClose: () => void;
  onJumpFolder: (folderId: number) => void;
  onJumpSmartFolder: (smartFolderId: number) => void;
  onJumpTag: (tagId: number) => void;
}> = ({ open, folders, smartFolders, tags, onClose, onJumpFolder, onJumpSmartFolder, onJumpTag }) => {
  const [kw, setKw] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setKw('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo(() => {
    const q = kw.trim().toLowerCase();
    const list: Array<{ type: 'smart' | 'folder' | 'tag'; id: number; label: string; sub: string; color?: string }> =
      [];

    for (const sf of smartFolders) {
      if (!q || sf.name.toLowerCase().includes(q)) {
        list.push({ type: 'smart', id: sf.id, label: sf.name, sub: '智能文件夹', color: sf.color });
      }
    }
    for (const f of folders) {
      if (!q || f.display_name.toLowerCase().includes(q)) {
        list.push({
          type: 'folder',
          id: f.id,
          label: f.display_name,
          sub: f.scanned ? `已导入 ${f.asset_count ?? 0} 项` : `未导入 · ${f.file_count_preview} 项`,
          color: f.color,
        });
      }
    }
    for (const t of tags) {
      if (!q || t.name.toLowerCase().includes(q)) {
        list.push({ type: 'tag', id: t.id, label: `#${t.name}`, sub: `标签 (${t.asset_count ?? 0})`, color: t.color });
      }
    }
    return list.slice(0, 30);
  }, [kw, folders, smartFolders, tags]);

  if (!open) return null;

  const activate = (item: (typeof items)[number]) => {
    if (item.type === 'folder') onJumpFolder(item.id);
    else if (item.type === 'smart') onJumpSmartFolder(item.id);
    else onJumpTag(item.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-24" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-2xl border border-white/15 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10">
          <Search className="w-4 h-4 text-blue-400" />
          <input
            ref={inputRef}
            value={kw}
            onChange={(e) => {
              setKw(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => Math.min(items.length - 1, c + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              }
              if (e.key === 'Enter' && items[cursor]) {
                activate(items[cursor]);
              }
            }}
            placeholder="快速跳转到文件夹、智能文件夹或标签... (↑↓选择，Enter进入)"
            className="flex-1 bg-transparent text-[13px] focus:outline-none"
          />
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 opacity-70">ESC</span>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {items.map((item, idx) => (
            <button
              key={`${item.type}-${item.id}`}
              onClick={() => activate(item)}
              className={`w-full flex items-center justify-between px-4 py-2 text-left text-[12px] ${
                idx === cursor ? 'bg-blue-600/25 text-blue-200' : 'hover:bg-white/5'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {item.type === 'smart' && <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: item.color }} />}
                {item.type === 'folder' && <FolderIcon className="w-3.5 h-3.5 shrink-0" style={{ color: item.color }} />}
                {item.type === 'tag' && <TagIcon className="w-3.5 h-3.5 shrink-0" style={{ color: item.color }} />}
                <span className="truncate">{item.label}</span>
              </span>
              <span className="text-[10px] opacity-60 shrink-0 ml-2">{item.sub}</span>
            </button>
          ))}
          {items.length === 0 && <div className="text-center text-[12px] opacity-50 py-8">无匹配项</div>}
        </div>
      </div>
    </div>
  );
};

/* ================= 2. Quick Tag Modal (T) ================= */

export const QuickTagModal: React.FC<{
  open: boolean;
  selectedCount: number;
  allTags: Tag[];
  onClose: () => void;
  onApplyTag: (tagName: string) => void;
}> = ({ open, selectedCount, allTags, onClose, onApplyTag }) => {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setInput('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const filtered = allTags.filter((t) => !input.trim() || t.name.toLowerCase().includes(input.trim().toLowerCase()));

  const submit = (tagName: string) => {
    if (!tagName.trim()) return;
    onApplyTag(tagName.trim());
    setInput('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-28" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-white/15 shadow-2xl p-4"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="text-[13px] font-semibold flex items-center gap-2">
            <TagIcon className="w-4 h-4 text-blue-400" />
            快速打标签（已选 {selectedCount} 项）
          </div>
          <button onClick={onClose} className="opacity-60 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
          className="flex gap-2 mb-3"
        >
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            placeholder="输入标签名回车添加..."
            className="flex-1 rounded-lg px-3 py-1.5 text-[12px] border border-white/10 focus:outline-none focus:border-blue-500"
            style={{ backgroundColor: 'var(--bg-input)' }}
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[12px] font-medium"
          >
            添加
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
          {filtered.slice(0, 30).map((t) => (
            <button
              key={t.id}
              onClick={() => submit(t.name)}
              className="px-2.5 py-1 rounded-full text-[11px] border border-white/10 hover:bg-blue-600/25 hover:border-blue-400/50 transition-colors"
            >
              + {t.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ================= 3. Smart Folder Editor Modal ================= */

export const SmartFolderModal: React.FC<{
  open: boolean;
  editing: SmartFolder | null;
  tags: Tag[];
  onClose: () => void;
  onSave: (name: string, color: string, rules: SmartFolderRules, id?: number) => void;
}> = ({ open, editing, tags, onClose, onSave }) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#8b5cf6');
  const [mediaType, setMediaType] = useState<MediaType | 'all'>('all');
  const [minRating, setMinRating] = useState(0);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [durationRange, setDurationRange] = useState<'all' | 'short' | 'medium' | 'long'>('all');
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (open) {
      setName(editing?.name || '');
      setColor(editing?.color || '#8b5cf6');
      setMediaType(editing?.rules.mediaType || 'all');
      setMinRating(editing?.rules.minRating || 0);
      setFavoritesOnly(Boolean(editing?.rules.favoritesOnly));
      setDurationRange(editing?.rules.durationRange || 'all');
      setTagIds(editing?.rules.tagIds || []);
      setSearch(editing?.rules.search || '');
    }
  }, [open, editing]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-white/15 shadow-2xl p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-400" />
            {editing ? '编辑智能文件夹' : '新建智能文件夹'}
          </h3>
          <button onClick={onClose} className="opacity-60 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-[12px]">
          <div>
            <label className="block opacity-70 mb-1">名称</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：史诗航拍高分BGM"
              className="w-full rounded-lg px-3 py-1.5 border border-white/10 focus:outline-none focus:border-blue-500"
              style={{ backgroundColor: 'var(--bg-input)' }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block opacity-70 mb-1">媒体类型</label>
              <select
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as MediaType | 'all')}
                className="w-full rounded-lg px-2.5 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value="all">全部</option>
                <option value="music">音乐</option>
                <option value="sfx">音效</option>
                <option value="video">视频</option>
                <option value="image">图片</option>
              </select>
            </div>

            <div>
              <label className="block opacity-70 mb-1">最低星级</label>
              <select
                value={minRating}
                onChange={(e) => setMinRating(Number(e.target.value))}
                className="w-full rounded-lg px-2.5 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value={0}>不限</option>
                <option value={1}>1★+</option>
                <option value={3}>3★+</option>
                <option value={4}>4★+</option>
                <option value={5}>仅 5★</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block opacity-70 mb-1">时长范围</label>
              <select
                value={durationRange}
                onChange={(e) => setDurationRange(e.target.value as 'all' | 'short' | 'medium' | 'long')}
                className="w-full rounded-lg px-2.5 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value="all">不限</option>
                <option value="short">&lt; 1 分钟</option>
                <option value="medium">1 - 3 分钟</option>
                <option value="long">&gt; 3 分钟</option>
              </select>
            </div>

            <div>
              <label className="block opacity-70 mb-1">关键词</label>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="可选关键词"
                className="w-full rounded-lg px-2.5 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={favoritesOnly} onChange={(e) => setFavoritesOnly(e.target.checked)} />
            <span>仅包含已收藏素材</span>
          </label>

          {tags.length > 0 && (
            <div>
              <label className="block opacity-70 mb-1">必须包含标签</label>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {tags.slice(0, 20).map((t) => {
                  const active = tagIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setTagIds((prev) => (active ? prev.filter((x) => x !== t.id) : [...prev, t.id]))
                      }
                      className={`px-2 py-0.5 rounded-full text-[11px] border ${
                        active ? 'bg-blue-600 text-white border-blue-500' : 'border-white/10 opacity-70'
                      }`}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-3.5 py-1.5 rounded-lg bg-white/10 text-[12px]">
            取消
          </button>
          <button
            onClick={() => {
              if (!name.trim()) return;
              onSave(
                name.trim(),
                color,
                { mediaType, minRating, favoritesOnly, durationRange, tagIds, tagMode: 'AND', search },
                editing?.id
              );
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[12px] font-medium"
          >
            保存规则
          </button>
        </div>
      </div>
    </div>
  );
};

/* ================= 4. Tag Manager Modal ================= */

export const TagManagerModal: React.FC<{
  open: boolean;
  tags: Tag[];
  onClose: () => void;
  onRefresh: () => void;
}> = ({ open, tags, onClose, onRefresh }) => {
  const [mergeSource, setMergeSource] = useState<number | null>(null);
  const [filter, setFilter] = useState('');

  if (!open) return null;

  const grouped = new Map<string, Tag[]>();
  for (const t of tags) {
    if (filter.trim() && !t.name.toLowerCase().includes(filter.trim().toLowerCase())) continue;
    const g = t.group_name || '默认';
    const arr = grouped.get(g) || [];
    arr.push(t);
    grouped.set(g, arr);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-6" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[80vh] rounded-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2 font-semibold text-[14px]">
            <TagIcon className="w-4 h-4 text-blue-400" />
            标签管理中心 ({tags.length})
          </div>
          <div className="flex items-center gap-2">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="搜索标签..."
              className="rounded-md px-2.5 py-1 text-[12px] border border-white/10"
              style={{ backgroundColor: 'var(--bg-input)' }}
            />
            <button
              onClick={async () => {
                await window.eagle.cleanupEmptyTags();
                onRefresh();
              }}
              className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[11px]"
            >
              清理空标签
            </button>
            <button onClick={onClose} className="opacity-60 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {mergeSource && (
          <div className="px-5 py-2 bg-blue-600/20 text-blue-200 text-[12px] flex items-center justify-between">
            <span>
              正在合并标签「{tags.find((t) => t.id === mergeSource)?.name}」— 请点击下方要合并到的目标标签
            </span>
            <button onClick={() => setMergeSource(null)} className="underline">
              取消合并
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {Array.from(grouped.entries()).map(([groupName, groupTags]) => (
            <div key={groupName}>
              <div className="text-[11px] font-semibold opacity-60 uppercase tracking-wider mb-2">
                {groupName} ({groupTags.length})
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {groupTags.map((t) => (
                  <div
                    key={t.id}
                    onClick={async () => {
                      if (mergeSource && mergeSource !== t.id) {
                        await window.eagle.mergeTags(mergeSource, t.id);
                        setMergeSource(null);
                        onRefresh();
                      }
                    }}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-[12px] ${
                      mergeSource && mergeSource !== t.id
                        ? 'border-blue-500/50 cursor-pointer hover:bg-blue-600/20'
                        : 'border-white/10 bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                      <span className="truncate font-medium">{t.name}</span>
                      <span className="text-[10px] opacity-50">({t.asset_count || 0})</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        title="置顶标签"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await window.eagle.updateTag(t.id, { is_starred: t.is_starred ? 0 : 1 });
                          onRefresh();
                        }}
                        className="p-1 hover:bg-white/10 rounded"
                      >
                        <Star className={`w-3 h-3 ${t.is_starred ? 'text-amber-400 fill-amber-400' : 'opacity-40'}`} />
                      </button>
                      <button
                        title="合并到其他标签"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMergeSource(t.id);
                        }}
                        className="p-1 hover:bg-white/10 rounded opacity-60 hover:opacity-100"
                      >
                        <Merge className="w-3 h-3" />
                      </button>
                      <button
                        title="删除标签"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await window.eagle.deleteTag(t.id);
                          onRefresh();
                        }}
                        className="p-1 hover:bg-rose-500/20 text-rose-400 rounded opacity-60 hover:opacity-100"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ================= 5. Library Health Check Modal (Broken Files + Duplicates) ================= */

export const DuplicateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onMerged: () => void;
}> = ({ open, onClose, onMerged }) => {
  const [tab, setTab] = useState<'broken' | 'duplicates'>('broken');
  const [brokenItems, setBrokenItems] = useState<BrokenAssetInfo[]>([]);
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(false);

  const loadBroken = async () => {
    setLoading(true);
    const res = await window.eagle.scanBrokenAssets();
    setBrokenItems(res);
    setLoading(false);
  };

  const loadDuplicates = async () => {
    setLoading(true);
    const res = await window.eagle.findDuplicates();
    setGroups(res);
    setLoading(false);
  };

  useEffect(() => {
    if (!open) return;
    if (tab === 'broken') loadBroken();
    else loadDuplicates();
  }, [open, tab]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-6" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[82vh] rounded-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 font-semibold text-[14px]">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              素材库体检中心
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/25 text-[12px]">
              <button
                onClick={() => setTab('broken')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  tab === 'broken' ? 'bg-rose-500/25 text-rose-300 font-medium' : 'opacity-65 hover:opacity-100'
                }`}
              >
                损坏 / 假文件 ({brokenItems.length})
              </button>
              <button
                onClick={() => setTab('duplicates')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  tab === 'duplicates' ? 'bg-emerald-500/25 text-emerald-300 font-medium' : 'opacity-65 hover:opacity-100'
                }`}
              >
                重复素材 ({groups.length})
              </button>
            </div>
          </div>
          <button onClick={onClose} className="opacity-60 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'broken' ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {loading && <div className="text-center py-10 opacity-60 text-[13px]">正在检测文件头与音频完整性...</div>}
            {!loading && brokenItems.length === 0 && (
              <div className="text-center py-12 opacity-60 text-[13px]">
                太棒了！当前已导入的素材全部正常，没有发现损坏文件或 HTML 伪装假音频。
              </div>
            )}
            {!loading && brokenItems.length > 0 && (
              <>
                <div className="flex items-center justify-between p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-[12px]">
                  <span className="flex items-center gap-2 text-rose-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    共发现 {brokenItems.length} 个无效/损坏文件（如 HTML 伪装成 MP3，导致点开没反应）
                  </span>
                  <button
                    onClick={async () => {
                      await window.eagle.trashBrokenAssets(brokenItems.map((b) => b.id));
                      await loadBroken();
                      onMerged();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium shrink-0 ml-3"
                  >
                    一键移入回收站（不删原文件）
                  </button>
                </div>

                <div className="space-y-1.5">
                  {brokenItems.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-black/20 border border-white/5 text-[12px]"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{b.name}</div>
                        <div className="text-[10px] opacity-55 truncate">
                          {b.folder_name} · {formatFileSize(b.size)} · <span className="text-rose-400">{b.reason}</span>
                        </div>
                      </div>
                      <button
                        onClick={() => window.eagle.showInFinder(b.path)}
                        className="text-[11px] px-2 py-1 rounded bg-white/10 hover:bg-white/15 shrink-0 ml-2"
                      >
                        Finder
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {loading && <div className="text-center py-10 opacity-60 text-[13px]">正在比对文件指纹与时长...</div>}
            {!loading && groups.length === 0 && (
              <div className="text-center py-12 opacity-60 text-[13px]">
                当前已导入素材中没有发现重复文件（合并仅整理数据库与标签，绝不删除硬盘原文件）
              </div>
            )}
            {!loading && groups.length > 0 && (
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[12px]">
                <span className="text-emerald-300">
                  共发现 <b>{groups.length}</b> 组重复素材（点击右侧按钮一键合并：每组保留最高音质并汇聚所有标签，绝不删原文件）
                </span>
                <button
                  onClick={async () => {
                    setLoading(true);
                    await window.eagle.mergeAllDuplicates();
                    await loadDuplicates();
                    onMerged();
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-medium shrink-0 ml-3 shadow-lg"
                >
                  一键全部合并标签 ({groups.length} 组)
                </button>
              </div>
            )}
            {groups.slice(0, 120).map((g) => (
              <div key={g.key} className="rounded-xl border border-white/10 p-3.5 space-y-2 bg-white/[0.02]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                    <CopyCheck className="w-3 h-3 inline mr-1" />
                    {g.reason === 'hash' ? '完全相同文件 (指纹一致)' : '同名同长度音频'} · {g.assets.length} 份
                  </span>
                  <button
                    onClick={async () => {
                      const keep = g.assets[0];
                      const rem = g.assets.slice(1).map((a) => a.id);
                      await window.eagle.mergeDuplicates(keep.id, rem);
                      await loadDuplicates();
                      onMerged();
                    }}
                    className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    保留首项并合并标签
                  </button>
                </div>
                <div className="space-y-1">
                  {g.assets.map((a, idx) => (
                    <div key={a.id} className="flex items-center justify-between text-[12px] px-2 py-1 rounded bg-black/20">
                      <div className="truncate">
                        <span className="text-[10px] mr-2 opacity-50">{idx === 0 ? '[保留]' : '[重复]'}</span>
                        <span className="font-medium">{a.name}</span>
                        <span className="text-[11px] opacity-50 ml-2">{a.folder_name}</span>
                      </div>
                      <span className="text-[11px] opacity-60 tabular-nums shrink-0 ml-2">
                        {formatDuration(a.duration)} · {formatFileSize(a.size)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
