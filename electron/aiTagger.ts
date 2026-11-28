import { execFile } from 'child_process';
import fs from 'fs';
import { promisify } from 'util';
import {
  attachTagToAsset,
  getOrCreateTag,
  queryAssets,
  runInTransaction,
  saveDatabaseImmediate,
  updateAssetMeta,
} from './db';
import type { Asset, AssetMarker, MediaType } from './types';

const execFileAsync = promisify(execFile);

export interface AiConfig {
  provider: 'deepseek' | 'openai' | 'ollama';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/chat/completions',
  apiKey: '',
  model: 'deepseek-chat',
};

export interface AiProgress {
  mode: 'acoustic' | 'llm';
  current: number;
  total: number;
  taggedCount: number;
  message: string;
  done: boolean;
}

// Standardized video editor taxonomy for BGM & SFX
export const EDITOR_TAXONOMY = {
  bgm: {
    情绪: ['欢快', '治愈温暖', '燃/热血', '史诗震撼', '高级感', '忧伤抒情', '悬疑紧张', '搞笑诙谐', '浪漫甜蜜', '平静放松', '励志大气'],
    场景: ['Vlog日常', '旅拍风景', '航拍延时', '踩点卡点', '口播铺底', '科技评测', '穿搭美妆', '美食探店', '婚礼恋爱', '企业宣传片', '电影解说', '片尾升华'],
    节奏: ['慢节奏', '中速稳健', '快节奏踩点', '渐强递进'],
    风格: ['纯音乐', '钢琴', '吉他', '电子EDM', '日系清新', '国风古风', '爵士Lofi', '交响管弦', '摇滚'],
  },
  sfx: {
    音效分类: ['转场音效', '搞笑综艺', '动物人声', '环境自然', 'UI提示音', '重击节奏', '表情包/配音'],
  },
};

const FFMPEG_PATHS = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg'];
function getFfmpeg(): string | null {
  for (const p of FFMPEG_PATHS) {
    if (p === 'ffmpeg' || fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * Local zero-cost acoustic analyzer using ffmpeg astats/volumedetect
 * Derives loudness/dynamic energy tags + detects climax timestamp marker
 */
export async function runLocalAcousticTagging(
  assetIds: number[],
  onProgress?: (p: AiProgress) => void
): Promise<{ processed: number; tagged: number }> {
  const ffmpeg = getFfmpeg();
  if (!ffmpeg) throw new Error('未找到 ffmpeg，无法进行本地声学分析');

  const all = queryAssets({ hideBroken: true });
  const idSet = new Set(assetIds);
  const targets = all.filter((a) => idSet.has(a.id) && (a.media_type === 'music' || a.media_type === 'sfx'));

  let current = 0;
  let tagged = 0;
  const total = targets.length;
  const CONCURRENCY = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < targets.length) {
      const asset = targets[cursor++];
      try {
        if (!fs.existsSync(asset.path)) continue;
        // Fast volumedetect on first 90s
        const { stderr } = await execFileAsync(
          ffmpeg!,
          ['-t', '90', '-i', asset.path, '-af', 'volumedetect', '-f', 'null', '-'],
          { timeout: 10000 }
        );
        const meanMatch = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
        const maxMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
        const meanDb = meanMatch ? parseFloat(meanMatch[1]) : -18;
        const maxDb = maxMatch ? parseFloat(maxMatch[1]) : -3;
        const dynamicRange = maxDb - meanDb;

        const tagsToApply: Array<{ name: string; group: string }> = [];

        if (asset.media_type === 'sfx' || asset.duration <= 15) {
          tagsToApply.push({ name: '短音效', group: '音效分类' });
        } else {
          if (meanDb >= -11.5) {
            tagsToApply.push({ name: '燃/热血', group: '情绪' });
            tagsToApply.push({ name: '快节奏踩点', group: '节奏' });
          } else if (meanDb <= -19) {
            tagsToApply.push({ name: '平静放松', group: '情绪' });
            tagsToApply.push({ name: '口播铺底', group: '场景' });
          } else {
            tagsToApply.push({ name: '中速稳健', group: '节奏' });
          }

          if (dynamicRange >= 14) {
            tagsToApply.push({ name: '渐强递进', group: '节奏' });
            if (asset.duration >= 90) tagsToApply.push({ name: '史诗震撼', group: '情绪' });
          }
        }

        // Add automatic climax preview marker around 32% if no markers yet
        if (!asset.markers_json && asset.duration > 35) {
          const climaxTime = Number((asset.duration * 0.32).toFixed(1));
          const markers: AssetMarker[] = [{ id: `ai-${Date.now()}`, time: climaxTime, label: 'AI高潮参考点' }];
          updateAssetMeta(asset.id, { markers_json: JSON.stringify(markers) });
        }

        for (const t of tagsToApply) {
          const tagObj = getOrCreateTag(t.name, t.group, undefined, true);
          attachTagToAsset(asset.id, tagObj.id, true);
        }
        if (tagsToApply.length > 0) tagged++;
      } catch {
        // skip unreadable item
      }
      current++;
      if (onProgress && (current % 2 === 0 || current === total)) {
        onProgress({
          mode: 'acoustic',
          current,
          total,
          taggedCount: tagged,
          message: `正在声学分析 (${current}/${total})`,
          done: false,
        });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, total)) }, () => worker()));
  saveDatabaseImmediate();

  onProgress?.({
    mode: 'acoustic',
    current: total,
    total,
    taggedCount: tagged,
    message: `声学分析完成，共打标 ${tagged} 首`,
    done: true,
  });

  return { processed: total, tagged };
}

export async function testAiConnection(config: AiConfig): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  try {
    if (!config.apiKey && config.provider !== 'ollama') {
      return { ok: false, latencyMs: 0, message: '请填写 API Key' };
    }
    const res = await fetch(config.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model || 'deepseek-chat',
        max_tokens: 12,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      return { ok: false, latencyMs, message: `HTTP ${res.status}: ${txt.slice(0, 140)}` };
    }
    return { ok: true, latencyMs, message: `连接成功 (${latencyMs}ms)` };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - start, message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Batch semantic AI tagging via DeepSeek / OpenAI-compatible API
 * Uses the standardized (or user-customized) video-editor taxonomy so tags stay clean, consistent, and searchable.
 */
export async function runLlmBatchTagging(
  config: AiConfig,
  options: {
    mediaType?: MediaType | 'all';
    onlyUntagged?: boolean;
    limit?: number;
    assetIds?: number[];
    customTaxonomy?: Record<string, Record<string, string[]>>;
  },
  onProgress?: (p: AiProgress) => void
): Promise<{ processed: number; tagged: number }> {
  if (!config.apiKey && config.provider !== 'ollama') {
    throw new Error('请先填写 API Key');
  }

  let targets: Asset[];
  if (options.assetIds && options.assetIds.length > 0) {
    const idSet = new Set(options.assetIds);
    targets = queryAssets({ hideBroken: true }).filter((a) => idSet.has(a.id));
  } else {
    targets = queryAssets({
      mediaType: options.mediaType || 'all',
      untaggedOnly: options.onlyUntagged,
      hideBroken: true,
    });
  }

  const maxLimit = options.limit && options.limit > 0 ? options.limit : 200;
  targets = targets.slice(0, maxLimit);

  const total = targets.length;
  if (total === 0) {
    onProgress?.({ mode: 'llm', current: 0, total: 0, taggedCount: 0, message: '没有需要打标的素材', done: true });
    return { processed: 0, tagged: 0 };
  }

  const tax = options.customTaxonomy || EDITOR_TAXONOMY;
  const bgmLines = Object.entries(tax.bgm || EDITOR_TAXONOMY.bgm)
    .map(([g, words]) => `- ${g}：${words.join('、')}`)
    .join('\n');
  const sfxLines = Object.entries(tax.sfx || EDITOR_TAXONOMY.sfx)
    .map(([g, words]) => `- ${g}：${words.join('、')}`)
    .join('\n');

  const systemPrompt = `你是专业短视频与影视剪辑配乐师。请根据给出的音频/音效文件名、所属目录、时长和类型，为每条素材从以下【标准剪辑词表】中挑选 2~4 个最精准的标签。

【BGM标准词表】
${bgmLines}

【音效SFX标准词表】
${sfxLines}

严格要求：
1. 必须优先使用上述标准词表中的词（完全一致），不要自造冗长短语；如果是具体音效（如猫叫、掌声、警笛）可额外附带1个简短具象词。
2. 只输出严格合法的 JSON 数组，不要任何 Markdown 代码块或解释文字。
3. 格式：[{"id": 123, "tags": [{"name": "治愈温暖", "group": "情绪"}, {"name": "Vlog日常", "group": "场景"}]}]`;

  const BATCH_SIZE = 30;
  let processed = 0;
  let tagged = 0;

  for (let i = 0; i < total; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    const payloadItems = batch.map((a) => ({
      id: a.id,
      name: a.name,
      folder: a.folder_name || '',
      type: a.media_type,
      duration_sec: Math.round(a.duration),
      bpm: a.bpm || undefined,
    }));

    onProgress?.({
      mode: 'llm',
      current: processed,
      total,
      taggedCount: tagged,
      message: `正在调用 ${config.model} 批量分析 (${processed}/${total})...`,
      done: false,
    });

    const res = await fetch(config.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model || 'deepseek-chat',
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(payloadItems) },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`AI 接口报错 (${res.status}): ${errText.slice(0, 200)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = json.choices?.[0]?.message?.content || '[]';
    const cleaned = rawContent
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    try {
      const parsed: Array<{ id: number; tags: Array<{ name: string; group?: string }> }> = JSON.parse(cleaned);
      if (Array.isArray(parsed)) {
        runInTransaction(() => {
          for (const item of parsed) {
            if (!item || typeof item.id !== 'number' || !Array.isArray(item.tags)) continue;
            let addedAny = false;
            for (const t of item.tags) {
              if (!t?.name || !t.name.trim()) continue;
              const tagObj = getOrCreateTag(t.name.trim(), t.group || 'AI风格', undefined, true);
              attachTagToAsset(item.id, tagObj.id, true);
              addedAny = true;
            }
            if (addedAny) tagged++;
          }
        });
      }
    } catch (err) {
      console.error('Failed to parse AI JSON:', err, cleaned.slice(0, 300));
    }

    processed += batch.length;
    onProgress?.({
      mode: 'llm',
      current: processed,
      total,
      taggedCount: tagged,
      message: `已完成 ${processed}/${total} 条分析`,
      done: false,
    });
  }

  saveDatabaseImmediate();

  onProgress?.({
    mode: 'llm',
    current: total,
    total,
    taggedCount: tagged,
    message: `AI 批量打标完成！共为 ${tagged} 条素材生成标准剪辑标签`,
    done: true,
  });

  return { processed, tagged };
}
