import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Database,
  Download,
  Eye,
  FolderOpen,
  HardDrive,
  Keyboard,
  Loader2,
  Palette,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { AppSettings, AudioOutputDevice, Library, StorageInfo, ThemeId } from '../types';
import { formatFileSize } from '../utils/format';

type SettingsTab = 'general' | 'playback' | 'storage' | 'ai' | 'shortcuts';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  theme: ThemeId;
  libraries: Library[];
  mpvStatus?: { available: boolean; path: string | null };
  mpvAudioDevices?: AudioOutputDevice[];
  webAudioDevices?: AudioOutputDevice[];
  onRefreshAudioDevices?: () => void;
  onClose: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onResetColumnWidths: () => void;
  onToggleAutoWatch: (libId: number, current: number) => void;
  onRefreshLibrary: (libId: number) => void;
  onRemoveLibrary: (libId: number) => void;
  onReclassified: (msg: string) => void;
  onToast: (msg: string) => void;
}

const THEMES: Array<{ id: ThemeId; label: string; dot: string }> = [
  { id: 'dark-gray', label: '深灰 (Eagle默认)', dot: '#1c1e22' },
  { id: 'pure-black', label: '纯黑 OLED', dot: '#09090b' },
  { id: 'blue-gray', label: '蓝灰专业', dot: '#192231' },
  { id: 'warm-dark', label: '暖暗护眼', dot: '#231f1d' },
  { id: 'light', label: '明亮浅色', dot: '#f3f4f6' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  theme,
  libraries,
  mpvStatus,
  mpvAudioDevices = [],
  webAudioDevices = [],
  onRefreshAudioDevices,
  onClose,
  onChangeTheme,
  onUpdateSettings,
  onResetColumnWidths,
  onToggleAutoWatch,
  onRefreshLibrary,
  onRemoveLibrary,
  onReclassified,
  onToast,
}) => {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [aiConfig, setAiConfig] = useState<{
    provider: 'deepseek' | 'openai' | 'ollama';
    baseUrl: string;
    apiKey: string;
    model: string;
  }>({
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/chat/completions',
    apiKey: '',
    model: 'deepseek-chat',
  });
  const [taxonomy, setTaxonomy] = useState<Record<string, Record<string, string[]>>>({});
  const [defaultTaxonomy, setDefaultTaxonomy] = useState<Record<string, Record<string, string[]>>>({});
  const [newTagInputs, setNewTagInputs] = useState<Record<string, string>>({});
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [reclassifying, setReclassifying] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAiTestResult(null);
    window.eagle.getStorageInfo().then(setStorageInfo);
    window.eagle.getAiConfig().then((res) => {
      if (res?.config) setAiConfig(res.config as typeof aiConfig);
      if (res?.taxonomy) setTaxonomy(res.taxonomy);
      if (res?.defaultTaxonomy) setDefaultTaxonomy(res.defaultTaxonomy);
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: '常规与外观', icon: <Palette className="w-4 h-4" /> },
    { id: 'playback', label: '播放与试听', icon: <PlayCircle className="w-4 h-4" /> },
    { id: 'storage', label: '素材库与存储', icon: <Database className="w-4 h-4" /> },
    { id: 'ai', label: 'AI 与词表', icon: <Bot className="w-4 h-4" /> },
    { id: 'shortcuts', label: '快捷键与关于', icon: <Keyboard className="w-4 h-4" /> },
  ];

  const handleAddTaxonomyWord = async (section: string, group: string) => {
    const key = `${section}:${group}`;
    const word = (newTagInputs[key] || '').trim();
    if (!word) return;
    const nextTax = structuredClone(taxonomy);
    if (!nextTax[section]) nextTax[section] = {};
    if (!nextTax[section][group]) nextTax[section][group] = [];
    if (!nextTax[section][group].includes(word)) {
      nextTax[section][group].push(word);
      setTaxonomy(nextTax);
      await onUpdateSettings({ customTaxonomy: nextTax });
    }
    setNewTagInputs((p) => ({ ...p, [key]: '' }));
  };

  const handleRemoveTaxonomyWord = async (section: string, group: string, word: string) => {
    const nextTax = structuredClone(taxonomy);
    if (nextTax[section]?.[group]) {
      nextTax[section][group] = nextTax[section][group].filter((w) => w !== word);
      setTaxonomy(nextTax);
      await onUpdateSettings({ customTaxonomy: nextTax });
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-5" onClick={onClose}>
      <div
        className="w-full max-w-4xl h-[78vh] rounded-2xl border border-white/15 shadow-2xl flex overflow-hidden"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Tab Rail */}
        <div
          className="w-48 shrink-0 border-r p-3 flex flex-col justify-between"
          style={{ backgroundColor: 'var(--bg-topbar)', borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <div className="px-2.5 py-2 text-[13px] font-semibold flex items-center gap-2 mb-2">
              <Sliders className="w-4 h-4 text-blue-400" />
              偏好设置
            </div>
            <div className="space-y-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[12px] transition-colors ${
                    tab === t.id
                      ? 'bg-blue-600/25 text-blue-300 font-medium'
                      : 'opacity-75 hover:opacity-100 hover:bg-white/[0.06]'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="px-2.5 py-2 text-[10px] opacity-45">
            FreeEagle v1.3.0
            <br />
            ⌘, 打开设置
          </div>
        </div>

        {/* Right Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <div
            className="h-12 px-6 border-b flex items-center justify-between shrink-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <h2 className="text-[14px] font-semibold">{tabs.find((t) => t.id === tab)?.label}</h2>
            <button onClick={onClose} className="p-1 rounded hover:bg-white/10 opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6 text-[12px]">
            {/* 1. General & Appearance */}
            {tab === 'general' && (
              <>
                <section className="space-y-2.5">
                  <div className="font-semibold text-[13px]">主题配色</div>
                  <div className="grid grid-cols-5 gap-2">
                    {THEMES.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => onChangeTheme(t.id)}
                        className={`p-2.5 rounded-xl border text-center space-y-2 transition-colors ${
                          theme === t.id
                            ? 'border-blue-500 bg-blue-600/15 text-blue-300 font-medium'
                            : 'border-white/10 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <div
                          className="w-full h-8 rounded-lg border border-zinc-500/40"
                          style={{ backgroundColor: t.dot }}
                        />
                        <div className="text-[11px] truncate">{t.label}</div>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">视图与默认布局</div>
                  <div className="flex items-center justify-between">
                    <div>
                      <div>启动默认视图模式</div>
                      <div className="text-[11px] opacity-55">新打开 FreeEagle 时默认的展示模式</div>
                    </div>
                    <select
                      value={settings.defaultViewMode}
                      onChange={(e) => onUpdateSettings({ defaultViewMode: e.target.value as 'list' | 'grid' })}
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="list">列表模式（适合音频波形与备注）</option>
                      <option value="grid">卡片模式（适合视频与图片）</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>默认卡片尺寸 ({settings.defaultCardSize}px)</div>
                      <div className="text-[11px] opacity-55">卡片视图下每张卡片的最小宽度</div>
                    </div>
                    <input
                      type="range"
                      min={160}
                      max={340}
                      step={10}
                      value={settings.defaultCardSize}
                      onChange={(e) => onUpdateSettings({ defaultCardSize: Number(e.target.value) })}
                      className="w-40 accent-blue-500"
                    />
                  </div>

                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>启动时默认展开左侧文件夹树</div>
                      <div className="text-[11px] opacity-55">关闭时侧边栏聚焦标签分类，界面更简洁</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.defaultFoldersExpanded}
                      onChange={(e) => onUpdateSettings({ defaultFoldersExpanded: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">状态栏与后台驻留</div>
                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>点击关闭按钮 (⌘W / 红色关闭键) 时隐藏到顶部状态栏</div>
                      <div className="text-[11px] opacity-55">隐藏后后台继续播歌，可在状态栏/程序坞右键控制或选择退出</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.closeToTray ?? true}
                      onChange={(e) => onUpdateSettings({ closeToTray: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>点击最小化按钮时收起到顶部状态栏</div>
                      <div className="text-[11px] opacity-55">替代最小化进程序坞，直接由顶部状态栏图标一键呼出</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.minimizeToTray ?? true}
                      onChange={(e) => onUpdateSettings({ minimizeToTray: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>在 macOS 顶部状态栏显示实时歌词</div>
                      <div className="text-[11px] opacity-55">随音乐实时滚动显示当前歌词（纯音乐/无歌词时显示曲名）</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.menuBarLyrics ?? true}
                      onChange={(e) => onUpdateSettings({ menuBarLyrics: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                  {(settings.menuBarLyrics ?? true) && (
                    <div className="pl-3 border-l-2 border-blue-500/30 space-y-2.5 ml-1">
                      <label className="flex items-center justify-between cursor-pointer py-0.5">
                        <div>
                          <div>状态栏歌词附带双语译文</div>
                          <div className="text-[11px] opacity-55">外语歌曲在状态栏同时展示翻译内容</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={settings.menuBarLyricsBilingual ?? false}
                          onChange={(e) => onUpdateSettings({ menuBarLyricsBilingual: e.target.checked })}
                          className="w-4 h-4 accent-blue-500"
                        />
                      </label>
                      <div className="flex items-center justify-between">
                        <div>
                          <div>状态栏歌词显示宽度</div>
                          <div className="text-[11px] opacity-55">刘海屏 MacBook 建议选紧凑或标准长度避免被遮挡</div>
                        </div>
                        <select
                          value={settings.menuBarLyricsMaxChars ?? 24}
                          onChange={(e) => onUpdateSettings({ menuBarLyricsMaxChars: Number(e.target.value) })}
                          className="rounded-lg px-2.5 py-1 border border-white/10"
                          style={{ backgroundColor: 'var(--bg-input)' }}
                        >
                          <option value={16}>紧凑（16 字，防刘海遮挡）</option>
                          <option value={24}>标准（24 字，推荐）</option>
                          <option value={34}>宽屏（34 字，外接显示器）</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <div>
                      <div>重置列表列宽</div>
                      <div className="text-[11px] opacity-55">将名称 / 波形 / 标签 / 备注列恢复为默认宽度</div>
                    </div>
                    <button
                      onClick={() => {
                        onResetColumnWidths();
                        onToast('列表列宽已重置');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      重置列宽
                    </button>
                  </div>
                </section>
              </>
            )}

            {/* 2. Playback & Preview */}
            {tab === 'playback' && (
              <>
                <section className="space-y-3">
                  <div className="font-semibold text-[13px]">音频极速盲选</div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>「高潮起播」模式跳转策略</div>
                      <div className="text-[11px] opacity-55">开启底部「高潮起播」后，切歌自动跳转的起点位置</div>
                    </div>
                    <select
                      value={settings.chorusMode}
                      onChange={(e) =>
                        onUpdateSettings({ chorusMode: e.target.value as AppSettings['chorusMode'] })
                      }
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="auto">AI 智能识别波形最大能量段（推荐）</option>
                      <option value="20">固定从 20% 进度起播</option>
                      <option value="30">固定从 30% 进度起播</option>
                      <option value="40">固定从 40% 进度起播</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>单曲播放结束后行为</div>
                      <div className="text-[11px] opacity-55">一首 BGM 播放到末尾时的默认动作</div>
                    </div>
                    <select
                      value={settings.onTrackEnded}
                      onChange={(e) =>
                        onUpdateSettings({ onTrackEnded: e.target.value as AppSettings['onTrackEnded'] })
                      }
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="next">自动播放下一首</option>
                      <option value="loop">单曲循环</option>
                      <option value="stop">停止播放</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>左右方向键 (← / →) 快进退步长</div>
                      <div className="text-[11px] opacity-55">试听音频时每次跳转的秒数</div>
                    </div>
                    <select
                      value={settings.seekStepSeconds}
                      onChange={(e) => onUpdateSettings({ seekStepSeconds: Number(e.target.value) })}
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value={5}>5 秒</option>
                      <option value={10}>10 秒</option>
                      <option value={15}>15 秒</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>上下方向键 (↑ / ↓) 切歌时自动起播</div>
                      <div className="text-[11px] opacity-55">关闭时仅移动选中行，按 Space 才播放</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.autoPlayOnStep}
                      onChange={(e) => onUpdateSettings({ autoPlayOnStep: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">视频灯箱预览</div>
                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>打开视频灯箱时自动播放</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.videoAutoPlay}
                      onChange={(e) => onUpdateSettings({ videoAutoPlay: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>打开视频灯箱时默认静音</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.videoMutedDefault}
                      onChange={(e) => onUpdateSettings({ videoMutedDefault: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[13px]">音频输出端口 &amp; Hi-Res 高解析直通 (mpv)</div>
                      <div className="text-[11px] opacity-55">
                        支持 &gt;48kHz (96kHz/192kHz/DSD) 无重采样源码直通外置声卡 / DAC
                      </div>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                        mpvStatus?.available ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {mpvStatus?.available ? 'mpv 引擎已就绪' : '未检测到 mpv'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>音频播放引擎策略</div>
                      <div className="text-[11px] opacity-55">自动模式在 Hi-Res / 无损 / 独占时启用 mpv，其余极速秒开</div>
                    </div>
                    <select
                      value={settings.audioEngine}
                      onChange={(e) => onUpdateSettings({ audioEngine: e.target.value as AppSettings['audioEngine'] })}
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="auto">智能切换（推荐：Hi-Res 用 mpv，普通用内置）</option>
                      <option value="mpv">始终使用 mpv 发烧级引擎</option>
                      <option value="html5">仅使用内置浏览器音频</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div>CoreAudio 音频输出端口（mpv 引擎）</div>
                      <div className="text-[11px] opacity-55">指定独立声卡 / USB DAC / 监听音箱，不受系统混音限制</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={settings.mpvAudioDevice}
                        onChange={(e) => onUpdateSettings({ mpvAudioDevice: e.target.value })}
                        className="rounded-lg px-3 py-1.5 border border-white/10 max-w-[230px]"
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
                      {onRefreshAudioDevices && (
                        <button
                          onClick={onRefreshAudioDevices}
                          title="刷新音频输出设备列表"
                          className="p-2 rounded-lg bg-white/10 hover:bg-white/15"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div>内置浏览器音频输出端口</div>
                      <div className="text-[11px] opacity-55">用于普通试听和内置视频灯箱的端口指定</div>
                    </div>
                    <select
                      value={settings.webAudioDeviceId}
                      onChange={(e) => onUpdateSettings({ webAudioDeviceId: e.target.value })}
                      className="rounded-lg px-3 py-1.5 border border-white/10 max-w-[230px]"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="">默认输出设备</option>
                      {webAudioDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>CoreAudio 独占模式（Bit-Perfect 源码直通）</div>
                      <div className="text-[11px] opacity-55">
                        开启后自动锁定外置 DAC 硬件采样率（如 96/192kHz），避开系统 SRC 劣化
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.audioExclusive}
                      onChange={(e) => onUpdateSettings({ audioExclusive: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>启用 Soxr 极高品质重采样</div>
                      <div className="text-[11px] opacity-55">当设备不支持源采样率时使用 28-bit 精度重采样</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.audioHighQualityResample}
                      onChange={(e) => onUpdateSettings({ audioHighQualityResample: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>声道输出监听模式</div>
                      <div className="text-[11px] opacity-55">排查剪辑双声道麦克风或单边音频时非常实用</div>
                    </div>
                    <select
                      value={settings.audioChannelMode}
                      onChange={(e) =>
                        onUpdateSettings({ audioChannelMode: e.target.value as AppSettings['audioChannelMode'] })
                      }
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="stereo">立体声 (Stereo)</option>
                      <option value="left">仅左声道 (Left → 双耳)</option>
                      <option value="right">仅右声道 (Right → 双耳)</option>
                      <option value="mono">混合单声道 (Mono)</option>
                    </select>
                  </div>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">电影与高画质视频引擎（参考 PotPlayer）</div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>视频播放引擎策略</div>
                      <div className="text-[11px] opacity-55">MKV / ProRes / HEVC / HDR 电影推荐使用 mpv 影院硬解</div>
                    </div>
                    <select
                      value={settings.videoEngine}
                      onChange={(e) => onUpdateSettings({ videoEngine: e.target.value as AppSettings['videoEngine'] })}
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="auto">智能切换（普通短视频灯箱，电影自动 mpv）</option>
                      <option value="mpv">始终使用 mpv 影院窗口</option>
                      <option value="html5">始终使用内置灯箱预览</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div>GPU 渲染画质预设</div>
                      <div className="text-[11px] opacity-55">基于 libplacebo (Metal) + VideoToolbox 硬件加速</div>
                    </div>
                    <select
                      value={settings.videoQualityPreset}
                      onChange={(e) =>
                        onUpdateSettings({ videoQualityPreset: e.target.value as AppSettings['videoQualityPreset'] })
                      }
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    >
                      <option value="high">高画质锐化 + 去色带 (high-quality + deband)</option>
                      <option value="balanced">均衡（gpu-next + VideoToolbox 硬解）</option>
                      <option value="fast">极速硬解（低功耗）</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer py-1">
                    <div>
                      <div>HDR10 / HLG / Dolby Vision 实时色调映射</div>
                      <div className="text-[11px] opacity-55">在普通 SDR 屏幕播放 HDR 电影时不发灰、不过曝</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.videoHdrToneMapping}
                      onChange={(e) => onUpdateSettings({ videoHdrToneMapping: e.target.checked })}
                      className="w-4 h-4 accent-blue-500"
                    />
                  </label>
                </section>
              </>
            )}

            {/* 3. Library & Storage */}
            {tab === 'storage' && (
              <>
                <section className="space-y-3">
                  <div className="font-semibold text-[13px]">音乐 vs 音效智能归类</div>
                  <div className="rounded-xl border border-white/10 p-3.5 bg-white/[0.02] space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div>短音频自动归为「音效」的时长阈值：{settings.sfxMaxDuration} 秒</div>
                        <div className="text-[11px] opacity-55">
                          没有明显「BGM/伴奏/背景音乐」关键字且时长 ≤ {settings.sfxMaxDuration} 秒的音频归为音效，其余归为音乐
                        </div>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={60}
                        step={5}
                        value={settings.sfxMaxDuration}
                        onChange={(e) => onUpdateSettings({ sfxMaxDuration: Number(e.target.value) })}
                        className="w-36 accent-blue-500"
                      />
                    </div>
                    <button
                      disabled={reclassifying}
                      onClick={async () => {
                        setReclassifying(true);
                        const res = await window.eagle.reclassifyAudioTypes(settings.sfxMaxDuration);
                        setReclassifying(false);
                        onReclassified(`已重新归类：${res.movedToMusic} 首移入音乐，${res.movedToSfx} 条移入音效`);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium inline-flex items-center gap-2"
                    >
                      {reclassifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
                      立即按当前规则重新归类全部音乐与音效
                    </button>
                  </div>
                </section>

                <section className="space-y-2.5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">已挂载素材库目录 ({libraries.length})</div>
                  <div className="space-y-2">
                    {libraries.map((lib) => (
                      <div
                        key={lib.id}
                        className="flex items-center justify-between p-3 rounded-xl border border-white/10 bg-white/[0.02]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-medium">
                            <HardDrive className={`w-3.5 h-3.5 ${lib.is_online ? 'text-emerald-400' : 'text-rose-400'}`} />
                            <span className="truncate">{lib.name}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10">
                              {lib.is_online ? '在线' : '离线'} · {lib.asset_count || 0} 项
                            </span>
                          </div>
                          <div className="text-[10px] opacity-50 truncate mt-0.5">{lib.path}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 ml-3">
                          <button
                            onClick={() => onToggleAutoWatch(lib.id, lib.auto_watch)}
                            title="开启/关闭实时文件夹监听"
                            className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1 ${
                              lib.auto_watch ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-white/10 opacity-60'
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            监听
                          </button>
                          <button
                            onClick={() => onRefreshLibrary(lib.id)}
                            title="刷新目录结构"
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`确定从索引移除「${lib.name}」吗？（不会删除硬盘上的原文件）`)) {
                                onRemoveLibrary(lib.id);
                              }
                            }}
                            title="从索引移除（不删硬盘原文件）"
                            className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">数据库备份与缓存</div>
                  {storageInfo && (
                    <div className="rounded-xl border border-white/10 p-3.5 bg-white/[0.02] space-y-2 text-[11px]">
                      <div className="flex justify-between">
                        <span className="opacity-60">索引数据库位置</span>
                        <span className="truncate max-w-md opacity-85">{storageInfo.dbPath}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="opacity-60">数据库体积</span>
                        <span className="tabular-nums font-medium">{formatFileSize(storageInfo.dbSizeBytes)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="opacity-60">缩略图缓存体积</span>
                        <span className="tabular-nums">{formatFileSize(storageInfo.thumbCacheBytes)}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={async () => {
                        const res = await window.eagle.backupDatabase();
                        if (res.saved) onToast('数据库备份成功');
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      立即备份数据库
                    </button>
                    <button
                      onClick={() => window.eagle.openUserDataDir()}
                      className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      在 Finder 打开数据目录
                    </button>
                    <button
                      onClick={async () => {
                        const n = await window.eagle.clearThumbnailCache();
                        const info = await window.eagle.getStorageInfo();
                        setStorageInfo(info);
                        onToast(`已清理 ${n} 个缓存缩略图`);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      清理缩略图缓存
                    </button>
                  </div>
                </section>
              </>
            )}

            {/* 4. AI & Custom Taxonomy */}
            {tab === 'ai' && (
              <>
                <section className="space-y-3">
                  <div className="font-semibold text-[13px]">AI 接口与连接测试</div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      value={aiConfig.baseUrl}
                      onChange={(e) => setAiConfig((c) => ({ ...c, baseUrl: e.target.value }))}
                      placeholder="API Endpoint"
                      className="col-span-2 rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    />
                    <input
                      value={aiConfig.model}
                      onChange={(e) => setAiConfig((c) => ({ ...c, model: e.target.value }))}
                      placeholder="模型名称"
                      className="rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={aiConfig.apiKey}
                      onChange={(e) => setAiConfig((c) => ({ ...c, apiKey: e.target.value }))}
                      placeholder="API Key (sk-...)"
                      className="flex-1 rounded-lg px-3 py-1.5 border border-white/10"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                    />
                    <button
                      onClick={async () => {
                        await window.eagle.saveAiConfig(aiConfig);
                        onToast('AI 配置已保存');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15"
                    >
                      保存配置
                    </button>
                    <button
                      disabled={testingAi}
                      onClick={async () => {
                        setTestingAi(true);
                        await window.eagle.saveAiConfig(aiConfig);
                        const res = await window.eagle.testAiConnection(aiConfig);
                        setAiTestResult(res);
                        setTestingAi(false);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium flex items-center gap-1.5"
                    >
                      {testingAi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      测试连接
                    </button>
                  </div>
                  {aiTestResult && (
                    <div
                      className={`text-[11px] px-3 py-2 rounded-lg border ${
                        aiTestResult.ok
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                      }`}
                    >
                      {aiTestResult.message}
                    </div>
                  )}
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[13px]">自定义 AI 标准剪辑词表</div>
                      <div className="text-[11px] opacity-55">
                        AI 批量打标时将严格从以下词表选取标签（可增删你的专属频道标签如 #育儿 #萌娃）
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        setTaxonomy(defaultTaxonomy);
                        await onUpdateSettings({ customTaxonomy: undefined });
                        onToast('已恢复默认剪辑词表');
                      }}
                      className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      恢复默认
                    </button>
                  </div>

                  {(['bgm', 'sfx'] as const).map((section) =>
                    Object.entries(taxonomy[section] || {}).map(([group, words]) => {
                      const key = `${section}:${group}`;
                      return (
                        <div key={key} className="rounded-xl border border-white/10 p-3 bg-white/[0.02] space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-blue-300">
                              {section === 'bgm' ? 'BGM' : '音效'} · {group}
                            </span>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleAddTaxonomyWord(section, group);
                              }}
                              className="flex items-center gap-1"
                            >
                              <input
                                value={newTagInputs[key] || ''}
                                onChange={(e) => setNewTagInputs((p) => ({ ...p, [key]: e.target.value }))}
                                placeholder="添加新词..."
                                className="w-28 rounded px-2 py-0.5 text-[11px] border border-white/10"
                                style={{ backgroundColor: 'var(--bg-input)' }}
                              />
                              <button type="submit" className="p-1 rounded bg-blue-600 text-white">
                                <Plus className="w-3 h-3" />
                              </button>
                            </form>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {words.map((w) => (
                              <span
                                key={w}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-white/[0.06] border border-white/10"
                              >
                                {w}
                                <button
                                  onClick={() => handleRemoveTaxonomyWord(section, group, w)}
                                  className="opacity-50 hover:opacity-100 hover:text-rose-400"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </section>

                {storageInfo && (
                  <section className="pt-4 border-t space-y-1.5 text-[11px]" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="font-semibold text-[13px] mb-2">本机依赖环境</div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className={`w-3.5 h-3.5 ${storageInfo.ffmpegPath ? 'text-emerald-400' : 'text-rose-400'}`} />
                      <span>ffmpeg: {storageInfo.ffmpegPath || '未检测到（影响本地声学分析与视频抽帧）'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className={`w-3.5 h-3.5 ${storageInfo.ffprobePath ? 'text-emerald-400' : 'text-rose-400'}`} />
                      <span>ffprobe: {storageInfo.ffprobePath || '未检测到'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className={`w-3.5 h-3.5 ${storageInfo.mpvPath ? 'text-emerald-400' : 'text-amber-400'}`} />
                      <span>mpv: {storageInfo.mpvPath || '未检测到（brew install mpv 后可开启 >48kHz 独占与影院硬解）'}</span>
                    </div>
                  </section>
                )}
              </>
            )}

            {/* 5. Shortcuts & About */}
            {tab === 'shortcuts' && (
              <>
                <section className="space-y-2.5">
                  <div className="font-semibold text-[13px]">常用快捷键</div>
                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    {[
                      ['Space', '播放 / 暂停（或开关灯箱）'],
                      ['↑ / ↓', '切歌 / 上下切换素材'],
                      ['← / →', `快退 / 快进 ${settings.seekStepSeconds} 秒`],
                      ['1 ~ 5', '给选中素材打 1~5 星'],
                      ['F', '收藏 / 取消收藏'],
                      ['T', '快速给选中项打标签'],
                      ['⌘ F', '聚焦顶部搜索框'],
                      ['⌘ J', '快速跳转文件夹 / 标签'],
                      ['⌘ C', '复制真实文件（直接粘贴到剪映）'],
                      ['⌘ V', '从剪贴板粘贴截图入库'],
                      ['⌘ A', '全选当前列表素材'],
                      ['⌘ ,', '打开偏好设置'],
                    ].map(([k, desc]) => (
                      <div key={k} className="flex items-center justify-between p-2.5 rounded-lg bg-white/[0.03] border border-white/10">
                        <span className="opacity-80">{desc}</span>
                        <kbd className="px-2 py-0.5 rounded bg-black/35 border border-white/15 font-mono text-[11px]">{k}</kbd>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[13px]">标签与备注迁移导出</div>
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] opacity-65">将全部素材的路径、标签、星级、剪辑备注、时间点 Marker 导出为通用 JSON</div>
                    <button
                      onClick={async () => {
                        const res = await window.eagle.exportMetadata();
                        if (res.saved) onToast(`已导出 ${res.count} 条素材元数据`);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 flex items-center gap-1.5 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出 JSON
                    </button>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
