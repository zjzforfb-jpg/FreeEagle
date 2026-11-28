import React, { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Loader2, Sparkles, Wand2, Waves, X } from 'lucide-react';
import type { MediaType } from '../types';

interface AiConfig {
  provider: 'deepseek' | 'openai' | 'ollama';
  baseUrl: string;
  apiKey: string;
  model: string;
}

interface AiProgress {
  mode: 'acoustic' | 'llm';
  current: number;
  total: number;
  taggedCount: number;
  message: string;
  done: boolean;
}

const PRESETS: Record<AiConfig['provider'], { baseUrl: string; model: string; label: string }> = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    label: 'DeepSeek (推荐·中文最准)',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    label: 'OpenAI / 兼容接口',
  },
  ollama: {
    baseUrl: 'http://127.0.0.1:11434/v1/chat/completions',
    model: 'qwen2.5:7b',
    label: '本地 Ollama (免费离线)',
  },
};

export const AiTagModal: React.FC<{
  open: boolean;
  selectedAssetIds: number[];
  onClose: () => void;
  onFinished: (msg: string) => void;
}> = ({ open, selectedAssetIds, onClose, onFinished }) => {
  const [config, setConfig] = useState<AiConfig>({
    provider: 'deepseek',
    baseUrl: PRESETS.deepseek.baseUrl,
    apiKey: '',
    model: PRESETS.deepseek.model,
  });
  const [taxonomy, setTaxonomy] = useState<Record<string, Record<string, string[]>>>({});
  const [scope, setScope] = useState<'untagged_music' | 'all_music' | 'untagged_sfx' | 'selected'>('untagged_music');
  const [limit, setLimit] = useState(200);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<AiProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    window.eagle.getAiConfig().then((res) => {
      if (res?.config) setConfig(res.config as unknown as AiConfig);
      if (res?.taxonomy) setTaxonomy(res.taxonomy);
    });
    const unsub = window.eagle.onAiProgress((p) => setProgress(p));
    return unsub;
  }, [open]);

  if (!open) return null;

  const handleSaveConfig = async () => {
    await window.eagle.saveAiConfig(config as unknown as Record<string, unknown>);
  };

  const handleRunLlm = async () => {
    setError(null);
    setRunning(true);
    setProgress(null);
    try {
      await handleSaveConfig();
      const opts: { mediaType?: MediaType | 'all'; onlyUntagged?: boolean; limit?: number; assetIds?: number[] } = {
        limit,
      };
      if (scope === 'untagged_music') {
        opts.mediaType = 'music';
        opts.onlyUntagged = true;
      } else if (scope === 'all_music') {
        opts.mediaType = 'music';
        opts.onlyUntagged = false;
      } else if (scope === 'untagged_sfx') {
        opts.mediaType = 'sfx';
        opts.onlyUntagged = true;
      } else if (scope === 'selected') {
        opts.assetIds = selectedAssetIds;
      }

      const res = await window.eagle.runLlmTagging(opts, config as unknown as Record<string, unknown>);
      onFinished(`DeepSeek 批量打标完成：共为 ${res.tagged} 条素材打上剪辑标准标签`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleRunAcoustic = async () => {
    setError(null);
    setRunning(true);
    setProgress(null);
    try {
      const targetIds =
        selectedAssetIds.length > 0
          ? selectedAssetIds
          : (await window.eagle.queryAssets({ mediaType: 'music', hideBroken: true })).slice(0, limit).map((a) => a.id);
      const res = await window.eagle.runAcousticTagging(targetIds);
      onFinished(`本地声学分析完成：共分析 ${res.processed} 首，打标 ${res.tagged} 首并自动标记高潮点`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-5" onClick={onClose}>
      <div
        className="w-full max-w-2xl max-h-[86vh] rounded-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--bg-panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2 font-semibold text-[14px]">
            <Bot className="w-4 h-4 text-blue-400" />
            AI 智能分析与批量自动打标
          </div>
          <button onClick={onClose} className="opacity-60 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-[12px]">
          {/* Built-in Editor Taxonomy Preview */}
          <div className="rounded-xl border border-white/10 p-3.5 bg-white/[0.02] space-y-2">
            <div className="font-medium text-blue-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              内置剪辑师标准分类体系（AI 严格按此词表归类，搜索极准）
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] opacity-80">
              {Object.entries(taxonomy.bgm || {}).map(([group, words]) => (
                <div key={group} className="bg-black/20 rounded-lg p-2">
                  <span className="font-semibold text-zinc-200">{group}：</span>
                  <span className="opacity-75">{words.join(' / ')}</span>
                </div>
              ))}
              {Object.entries(taxonomy.sfx || {}).map(([group, words]) => (
                <div key={group} className="bg-black/20 rounded-lg p-2 md:col-span-2">
                  <span className="font-semibold text-amber-300">{group}：</span>
                  <span className="opacity-75">{words.join(' / ')}</span>
                </div>
              ))}
            </div>
          </div>

          {/* LLM API Config */}
          <div className="space-y-3">
            <div className="font-medium opacity-80">1. AI 大模型批量语义打标配置</div>
            <div className="grid grid-cols-3 gap-2">
              {(['deepseek', 'openai', 'ollama'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() =>
                    setConfig((c) => ({
                      ...c,
                      provider: p,
                      baseUrl: PRESETS[p].baseUrl,
                      model: PRESETS[p].model,
                    }))
                  }
                  className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                    config.provider === p
                      ? 'bg-blue-600/20 border-blue-500/60 text-blue-300 font-medium'
                      : 'border-white/10 opacity-70 hover:opacity-100'
                  }`}
                >
                  {PRESETS[p].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block opacity-60 mb-1">API Key（本地保存）</label>
                <input
                  type="password"
                  value={config.apiKey}
                  onChange={(e) => setConfig((c) => ({ ...c, apiKey: e.target.value }))}
                  placeholder="sk-..."
                  className="w-full rounded-lg px-3 py-1.5 border border-white/10 focus:outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)' }}
                />
              </div>
              <div>
                <label className="block opacity-60 mb-1">模型名称</label>
                <input
                  value={config.model}
                  onChange={(e) => setConfig((c) => ({ ...c, model: e.target.value }))}
                  className="w-full rounded-lg px-3 py-1.5 border border-white/10 focus:outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)' }}
                />
              </div>
            </div>
          </div>

          {/* Scope & Batch Size */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block opacity-60 mb-1">打标范围</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as typeof scope)}
                className="w-full rounded-lg px-3 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value="untagged_music">未打标签的音乐（推荐先跑）</option>
                <option value="all_music">全部音乐（按标准体系补全情绪/场景/风格）</option>
                <option value="untagged_sfx">未打标签的音效</option>
                {selectedAssetIds.length > 0 && (
                  <option value="selected">仅当前选中的 {selectedAssetIds.length} 项</option>
                )}
              </select>
            </div>
            <div>
              <label className="block opacity-60 mb-1">单次最大处理数量</label>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="w-full rounded-lg px-3 py-1.5 border border-white/10"
                style={{ backgroundColor: 'var(--bg-input)' }}
              >
                <option value={60}>60 条（约 3 秒 · 试用体验）</option>
                <option value={200}>200 条（约 10 秒）</option>
                <option value={600}>600 条（约 30 秒）</option>
                <option value={2000}>2000 条（全量音乐批处理）</option>
                <option value={10000}>10000 条</option>
              </select>
            </div>
          </div>

          {/* Progress & Error */}
          {progress && (
            <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-blue-300">
                <span className="flex items-center gap-1.5">
                  {progress.done ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Loader2 className="w-4 h-4 animate-spin" />}
                  {progress.message}
                </span>
                <span className="tabular-nums">
                  {progress.current}/{progress.total}
                </span>
              </div>
              <div className="w-full h-1.5 bg-black/40 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all"
                  style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 100}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-300">{error}</div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-2 border-t border-white/10">
            <button
              onClick={handleRunAcoustic}
              disabled={running}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 flex items-center gap-2"
              title="免费离线：调用本机 ffmpeg 分析音频响度/能量动态并自动标高潮点"
            >
              <Waves className="w-4 h-4 text-cyan-400" />
              本地免费声学分析 + 标高潮点
            </button>

            <button
              onClick={handleRunLlm}
              disabled={running}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium flex items-center gap-2 shadow-lg shadow-blue-600/25"
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              立即用 DeepSeek 批量打标
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
