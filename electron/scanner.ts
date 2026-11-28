import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import {
  attachTagToAsset,
  detectBrokenReason,
  getAssetById,
  getFolderById,
  getOrCreateTag,
  markFolderScanned,
  saveDatabaseImmediate,
  updateAssetMeta,
  upsertAsset,
  upsertFolder,
} from './db';
import { Folder, MediaType, ScanProgress } from './types';

const execFileAsync = promisify(execFile);

const AUDIO_EXTS = new Set([
  '.mp3',
  '.wav',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
  '.aiff',
  '.aif',
  '.wma',
  '.dsf',
  '.dff',
  '.alac',
  '.ape',
  '.wv',
  '.mka',
  '.opus',
]);
const VIDEO_EXTS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.avi',
  '.webm',
  '.m4v',
  '.ts',
  '.m2ts',
  '.flv',
  '.rmvb',
  '.mpg',
  '.mpeg',
  '.wmv',
  '.3gp',
]);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.svg', '.tiff']);
const PDF_EXTS = new Set(['.pdf']);

let thumbCacheDir = '';

export function setThumbnailCacheDir(dir: string) {
  thumbCacheDir = dir;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function detectMediaType(ext: string, fallback: MediaType = 'music'): MediaType | null {
  const lower = ext.toLowerCase();
  if (AUDIO_EXTS.has(lower)) return fallback === 'sfx' ? 'sfx' : 'music';
  if (VIDEO_EXTS.has(lower)) return 'video';
  if (IMAGE_EXTS.has(lower)) return 'image';
  if (PDF_EXTS.has(lower)) return 'pdf';
  return null;
}

/**
 * Fast fingerprint hash (size + first 16KB + last 16KB) for instant duplicate detection even on huge files
 */
export function computeFastHash(filePath: string, size: number): string {
  try {
    const fd = fs.openSync(filePath, 'r');
    const chunkSize = Math.min(16384, size);
    const headBuf = Buffer.alloc(chunkSize);
    fs.readSync(fd, headBuf, 0, chunkSize, 0);
    const tailBuf = Buffer.alloc(chunkSize);
    if (size > chunkSize) {
      fs.readSync(fd, tailBuf, 0, chunkSize, Math.max(0, size - chunkSize));
    }
    fs.closeSync(fd);
    return crypto
      .createHash('md5')
      .update(String(size))
      .update(headBuf)
      .update(tailBuf)
      .digest('hex');
  } catch {
    return '';
  }
}

function parseFolderOrder(name: string): number {
  const match = name.match(/【(\d+)】|^(\d+)[.\-_、\s]/);
  if (match) return parseInt(match[1] || match[2], 10);
  return 9999;
}

function cleanFolderDisplayName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

const KEYWORD_TAG_RULES: Array<{ keyword: RegExp; tag: string; group: string }> = [
  { keyword: /航拍/i, tag: '航拍', group: '场景' },
  { keyword: /延时|timelapse/i, tag: '延时摄影', group: '场景' },
  { keyword: /vlog/i, tag: 'Vlog', group: '场景' },
  { keyword: /旅拍|旅行|游记/i, tag: '旅拍', group: '场景' },
  { keyword: /婚礼|快剪/i, tag: '婚礼快剪', group: '场景' },
  { keyword: /宣传片|企业|年会|颁奖/i, tag: '宣传片', group: '场景' },
  { keyword: /电影|ost/i, tag: '电影感', group: '风格' },
  { keyword: /史诗|震撼|大气|磅礴/i, tag: '史诗震撼', group: '情绪' },
  { keyword: /节奏|踩点|燃/i, tag: '节奏踩点', group: '情绪' },
  { keyword: /欢快|轻high/i, tag: '欢快', group: '情绪' },
  { keyword: /高级感|逼格|文艺|穿搭|美妆/i, tag: '高级感', group: '风格' },
  { keyword: /励志|思考/i, tag: '励志', group: '情绪' },
  { keyword: /纯音乐|伴奏/i, tag: '纯音乐', group: '风格' },
  { keyword: /日本|日系/i, tag: '日系', group: '风格' },
  { keyword: /影视飓风/i, tag: '影视飓风', group: '歌单' },
  { keyword: /猫的树/i, tag: '猫的树', group: '歌单' },
  { keyword: /大拍档|特里/i, tag: '视频大拍档', group: '歌单' },
  { keyword: /youtube|油管/i, tag: 'YouTube风格', group: '歌单' },
  { keyword: /采访/i, tag: '采访', group: '场景' },
  { keyword: /升格/i, tag: '升格', group: '场景' },
  { keyword: /音效|sfx/i, tag: '音效', group: '类型' },
];

export function extractTagsFromFolderName(folderName: string): Array<{ tag: string; group: string }> {
  const matched: Array<{ tag: string; group: string }> = [];
  const seen = new Set<string>();
  for (const rule of KEYWORD_TAG_RULES) {
    if (rule.keyword.test(folderName) && !seen.has(rule.tag)) {
      seen.add(rule.tag);
      matched.push({ tag: rule.tag, group: rule.group });
    }
  }
  return matched;
}

function countDirectMediaFiles(dirPath: string): number {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    let count = 0;
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isFile() && detectMediaType(path.extname(entry.name))) count++;
    }
    return count;
  } catch {
    return 0;
  }
}

export function importFoldersOnly(libraryId: number, rootPath: string): Folder[] {
  const imported: Folder[] = [];

  function walk(currentDir: string, depth: number) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    const subdirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

    const directMediaCount = countDirectMediaFiles(currentDir);

    if (directMediaCount > 0 || (depth > 0 && subdirs.length === 0)) {
      const folderName = path.basename(currentDir);
      const folder = upsertFolder({
        library_id: libraryId,
        parent_id: null,
        name: folderName,
        display_name: cleanFolderDisplayName(folderName),
        path: currentDir,
        sort_order: parseFolderOrder(folderName),
        file_count_preview: directMediaCount,
      });
      imported.push(folder);
    }

    if (depth < 4) {
      for (const sub of subdirs) {
        walk(path.join(currentDir, sub.name), depth + 1);
      }
    }
  }

  walk(rootPath, 0);
  saveDatabaseImmediate();
  return imported;
}

const FFPROBE_PATHS = ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe', 'ffprobe'];
const FFMPEG_PATHS = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg'];

let resolvedFfprobe: string | null | undefined;
let resolvedFfmpeg: string | null | undefined;

function getBin(paths: string[], cache: 'ffprobe' | 'ffmpeg'): string | null {
  if (cache === 'ffprobe' && resolvedFfprobe !== undefined) return resolvedFfprobe;
  if (cache === 'ffmpeg' && resolvedFfmpeg !== undefined) return resolvedFfmpeg;
  let found: string | null = null;
  for (const p of paths) {
    if (p === cache || fs.existsSync(p)) {
      found = p;
      break;
    }
  }
  if (cache === 'ffprobe') resolvedFfprobe = found;
  else resolvedFfmpeg = found;
  return found;
}

export interface ProbedMediaMeta {
  duration: number;
  bitrate: number;
  sample_rate: number;
  bit_depth: number;
  channels: number;
  channel_layout: string;
  audio_codec: string;
  video_codec: string;
  width: number;
  height: number;
  fps: number;
  hdr_type: string;
}

const EMPTY_META: ProbedMediaMeta = {
  duration: 0,
  bitrate: 0,
  sample_rate: 0,
  bit_depth: 0,
  channels: 0,
  channel_layout: '',
  audio_codec: '',
  video_codec: '',
  width: 0,
  height: 0,
  fps: 0,
  hdr_type: '',
};

const LOSSY_AUDIO_CODECS = new Set([
  'mp3',
  'mp2',
  'aac',
  'vorbis',
  'opus',
  'wmav1',
  'wmav2',
  'wmapro',
  'ac3',
  'eac3',
  'dts',
  'amr_nb',
  'amr_wb',
]);

function parseBitDepth(audioStream?: Record<string, unknown>): number {
  if (!audioStream) return 0;
  const codec = String(audioStream.codec_name || '').toLowerCase();
  if (LOSSY_AUDIO_CODECS.has(codec)) return 0;
  const raw = parseInt(String(audioStream.bits_per_raw_sample || audioStream.bits_per_sample || '0'), 10);
  if (raw > 0) return raw;
  const fmt = String(audioStream.sample_fmt || '').toLowerCase();
  if (fmt.startsWith('s16') || fmt.startsWith('u8')) return fmt.startsWith('u8') ? 8 : 16;
  if (fmt.startsWith('s24')) return 24;
  if (fmt.startsWith('s32') || fmt.startsWith('flt')) return 32;
  if (fmt.startsWith('dbl')) return 64;
  if (codec.startsWith('dsd_')) return 1;
  if (codec.includes('s24')) return 24;
  if (codec.includes('s16')) return 16;
  if (codec.includes('s32') || codec.includes('f32')) return 32;
  return 0;
}

function parseFps(videoStream?: Record<string, unknown>): number {
  if (!videoStream) return 0;
  const raw = String(videoStream.avg_frame_rate || videoStream.r_frame_rate || '');
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = parseFloat(parts[0]);
    const den = parseFloat(parts[1]);
    if (den > 0 && num > 0) {
      const val = Number((num / den).toFixed(2));
      if (val > 0 && val <= 240) return val;
    }
  }
  const f = parseFloat(raw);
  return Number.isFinite(f) && f > 0 && f <= 240 ? Number(f.toFixed(2)) : 0;
}

function parseHdrType(videoStream?: Record<string, unknown>): string {
  if (!videoStream) return '';
  const sideData = Array.isArray(videoStream.side_data_list)
    ? (videoStream.side_data_list as Array<Record<string, unknown>>)
    : [];
  for (const sd of sideData) {
    const t = String(sd.side_data_type || '').toLowerCase();
    if (t.includes('dolby vision') || t.includes('dovi')) return 'Dolby Vision';
  }
  const transfer = String(videoStream.color_transfer || '').toLowerCase();
  if (transfer === 'smpte2084') return 'HDR10';
  if (transfer === 'arib-std-b67') return 'HLG';
  return '';
}

export async function probeMediaMeta(filePath: string): Promise<ProbedMediaMeta> {
  const ffprobe = getBin(FFPROBE_PATHS, 'ffprobe');
  if (!ffprobe) return { ...EMPTY_META };
  try {
    const { stdout } = await execFileAsync(
      ffprobe,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { timeout: 8000 }
    );
    const data = JSON.parse(stdout);
    const format = data.format || {};
    const streams: Array<Record<string, unknown>> = data.streams || [];
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const videoStream = streams.find((s) => s.codec_type === 'video' && Number(s.width || 0) > 0);

    const rawBitrate =
      !videoStream && audioStream?.bit_rate
        ? parseInt(String(audioStream.bit_rate), 10)
        : parseInt(String(format.bit_rate || '0'), 10);

    return {
      duration: parseFloat(format.duration || '0') || 0,
      bitrate: Math.round((rawBitrate || 0) / 1000),
      sample_rate: parseInt(String(audioStream?.sample_rate || '0'), 10) || 0,
      bit_depth: parseBitDepth(audioStream),
      channels: Number(audioStream?.channels || 0),
      channel_layout: String(audioStream?.channel_layout || ''),
      audio_codec: String(audioStream?.codec_name || '').toUpperCase(),
      video_codec: String(videoStream?.codec_name || '').toUpperCase(),
      width: Number(videoStream?.width || 0),
      height: Number(videoStream?.height || 0),
      fps: parseFps(videoStream),
      hdr_type: parseHdrType(videoStream),
    };
  } catch {
    return { ...EMPTY_META };
  }
}

export async function probeAndSaveAssetMeta(assetId: number): Promise<ProbedMediaMeta | null> {
  const asset = getAssetById(assetId);
  if (!asset || !fs.existsSync(asset.path)) return null;
  const meta = await probeMediaMeta(asset.path);
  updateAssetMeta(assetId, {
    duration: meta.duration > 0 ? meta.duration : asset.duration,
    bitrate: meta.bitrate > 0 ? meta.bitrate : asset.bitrate,
    sample_rate: meta.sample_rate > 0 ? meta.sample_rate : asset.sample_rate,
    bit_depth: meta.bit_depth,
    channels: meta.channels,
    channel_layout: meta.channel_layout,
    audio_codec: meta.audio_codec,
    video_codec: meta.video_codec,
    width: meta.width > 0 ? meta.width : asset.width,
    height: meta.height > 0 ? meta.height : asset.height,
    fps: meta.fps,
    hdr_type: meta.hdr_type,
  });
  return meta;
}

/**
 * Extract normalized waveform peaks using ffmpeg for high-res / DSD / APE formats unsupported by Web Audio API
 */
export function extractWaveformWithFfmpeg(
  filePath: string,
  barCount = 120
): Promise<{ peaks: number[]; duration: number } | null> {
  const ffmpeg = getBin(FFMPEG_PATHS, 'ffmpeg');
  if (!ffmpeg || !fs.existsSync(filePath)) return Promise.resolve(null);

  return new Promise((resolve) => {
    const SAMPLE_RATE = 2000;
    const MAX_BYTES = 40 * 1024 * 1024;
    const proc = spawn(
      ffmpeg,
      ['-v', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', 'pipe:1'],
      { stdio: ['ignore', 'pipe', 'ignore'] }
    );

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ok || totalBytes < 4) {
        resolve(null);
        return;
      }
      const buf = Buffer.concat(chunks);
      const sampleCount = Math.floor(buf.length / 2);
      const blockSize = Math.max(1, Math.floor(sampleCount / barCount));
      const rawPeaks: number[] = [];
      let maxPeak = 0.001;

      for (let i = 0; i < barCount; i++) {
        const start = i * blockSize;
        let sum = 0;
        let count = 0;
        const step = Math.max(1, Math.floor(blockSize / 64));
        for (let j = 0; j < blockSize && start + j < sampleCount; j += step) {
          sum += Math.abs(buf.readInt16LE((start + j) * 2)) / 32768;
          count++;
        }
        const avg = count > 0 ? sum / count : 0;
        if (avg > maxPeak) maxPeak = avg;
        rawPeaks.push(avg);
      }

      const peaks = rawPeaks.map((p) => Number(Math.max(0.06, Math.min(1, p / maxPeak)).toFixed(3)));
      resolve({ peaks, duration: sampleCount / SAMPLE_RATE });
    };

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish(totalBytes >= 4);
    }, 15000);

    proc.stdout.on('data', (chunk: Buffer) => {
      if (totalBytes + chunk.length <= MAX_BYTES) {
        chunks.push(chunk);
        totalBytes += chunk.length;
      } else {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    });

    proc.on('error', () => finish(false));
    proc.on('close', (code) => finish(code === 0 || totalBytes > 1024));
  });
}

/**
 * Generate video poster thumbnail + 6-frame horizontal hover sprite strip using ffmpeg
 */
async function generateVideoThumbAndSprite(
  filePath: string,
  hash: string,
  duration: number
): Promise<{ thumbnail_path: string | null; sprite_path: string | null }> {
  const ffmpeg = getBin(FFMPEG_PATHS, 'ffmpeg');
  if (!ffmpeg || !thumbCacheDir) return { thumbnail_path: null, sprite_path: null };

  const key = hash || crypto.createHash('md5').update(filePath).digest('hex');
  const thumbPath = path.join(thumbCacheDir, `${key}_thumb.jpg`);
  const spritePath = path.join(thumbCacheDir, `${key}_sprite.jpg`);

  try {
    if (!fs.existsSync(thumbPath)) {
      const seekSec = duration > 2 ? Math.min(duration * 0.25, 10) : 0;
      await execFileAsync(
        ffmpeg,
        ['-ss', String(seekSec.toFixed(2)), '-i', filePath, '-vframes', '1', '-vf', 'scale=420:-2', '-q:v', '4', '-y', thumbPath],
        { timeout: 10000 }
      );
    }
    if (!fs.existsSync(spritePath) && duration > 1) {
      const fps = Math.max(0.05, 6 / Math.max(duration, 1));
      await execFileAsync(
        ffmpeg,
        [
          '-i',
          filePath,
          '-vf',
          `fps=${fps.toFixed(4)},scale=240:-2,tile=6x1`,
          '-frames:v',
          '1',
          '-q:v',
          '5',
          '-y',
          spritePath,
        ],
        { timeout: 15000 }
      );
    }
    return {
      thumbnail_path: fs.existsSync(thumbPath) ? thumbPath : null,
      sprite_path: fs.existsSync(spritePath) ? spritePath : null,
    };
  } catch {
    return {
      thumbnail_path: fs.existsSync(thumbPath) ? thumbPath : null,
      sprite_path: null,
    };
  }
}

/**
 * Extract 5 dominant HEX colors from an image or video thumbnail using ffmpeg 5x1 raw RGB downsample
 */
async function extractDominantColors(imagePath: string): Promise<string[] | null> {
  const ffmpeg = getBin(FFMPEG_PATHS, 'ffmpeg');
  if (!ffmpeg || !fs.existsSync(imagePath)) return null;
  try {
    const { stdout } = await execFileAsync(
      ffmpeg,
      ['-i', imagePath, '-vf', 'scale=5:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { encoding: 'buffer', timeout: 5000 }
    );
    const buf = stdout as unknown as Buffer;
    if (!buf || buf.length < 15) return null;
    const colors: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = buf[i * 3];
      const g = buf[i * 3 + 1];
      const b = buf[i * 3 + 2];
      const hex = `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
      if (!colors.includes(hex)) colors.push(hex);
    }
    return colors;
  } catch {
    return null;
  }
}

export async function importSingleFile(
  filePath: string,
  libraryId: number,
  folderId: number,
  defaultMediaType: MediaType = 'music',
  extraTagNames: string[] = []
): Promise<number | null> {
  if (!fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) return null;

  const ext = path.extname(filePath);
  const mediaType = detectMediaType(ext, defaultMediaType);
  if (!mediaType) return null;

  const hash = computeFastHash(filePath, stat.size);
  const meta =
    mediaType === 'pdf'
      ? { ...EMPTY_META }
      : await probeMediaMeta(filePath);

  let thumbnail_path: string | null = null;
  let sprite_path: string | null = null;
  let colors: string[] | null = null;

  if (mediaType === 'video') {
    const gen = await generateVideoThumbAndSprite(filePath, hash, meta.duration);
    thumbnail_path = gen.thumbnail_path;
    sprite_path = gen.sprite_path;
    if (thumbnail_path) colors = await extractDominantColors(thumbnail_path);
  } else if (mediaType === 'image') {
    colors = await extractDominantColors(filePath);
  }

  const baseName = path.basename(filePath, ext);
  const brokenReason = detectBrokenReason(filePath, stat.size, meta.duration, mediaType);
  const assetId = upsertAsset({
    library_id: libraryId,
    folder_id: folderId,
    path: filePath,
    name: baseName,
    ext: ext.replace('.', '').toLowerCase(),
    media_type: mediaType,
    size: stat.size,
    hash,
    duration: meta.duration,
    bitrate: meta.bitrate,
    sample_rate: meta.sample_rate,
    bit_depth: meta.bit_depth,
    channels: meta.channels,
    channel_layout: meta.channel_layout,
    audio_codec: meta.audio_codec,
    video_codec: meta.video_codec,
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    hdr_type: meta.hdr_type,
    is_broken: brokenReason ? 1 : 0,
    thumbnail_path,
    sprite_path,
    colors_json: colors ? JSON.stringify(colors) : null,
    mtime: Math.floor(stat.mtimeMs),
  });

  for (const tagName of extraTagNames) {
    if (tagName.trim()) {
      const t = getOrCreateTag(tagName.trim(), '自动');
      attachTagToAsset(assetId, t.id);
    }
  }

  return assetId;
}

export async function scanFolderAssets(
  folderId: number,
  defaultMediaType: MediaType = 'music',
  onProgress?: (progress: ScanProgress) => void
): Promise<{ imported: number }> {
  const folder = getFolderById(folderId);
  if (!folder || folder.is_virtual || !fs.existsSync(folder.path)) {
    throw new Error('文件夹不存在或外置硬盘未连接');
  }

  const entries = fs.readdirSync(folder.path, { withFileTypes: true });
  const mediaFiles = entries
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => {
      const ext = path.extname(e.name);
      const mediaType = detectMediaType(ext, defaultMediaType);
      return mediaType ? { name: e.name, ext: ext.toLowerCase(), mediaType } : null;
    })
    .filter((x): x is { name: string; ext: string; mediaType: MediaType } => x !== null);

  const autoTagDefs = extractTagsFromFolderName(folder.name);
  const autoTags = autoTagDefs.map((t) => getOrCreateTag(t.tag, t.group));

  // Include user-configured folder auto-tags
  if (folder.auto_tags_json) {
    try {
      const customAuto: string[] = JSON.parse(folder.auto_tags_json);
      for (const name of customAuto) {
        if (name.trim()) autoTags.push(getOrCreateTag(name.trim(), '自动'));
      }
    } catch {
      // ignore
    }
  }

  const total = mediaFiles.length;
  let current = 0;
  const CONCURRENCY = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < mediaFiles.length) {
      const idx = cursor++;
      const item = mediaFiles[idx];
      const fullPath = path.join(folder!.path, item.name);
      try {
        const assetId = await importSingleFile(fullPath, folder!.library_id, folder!.id, defaultMediaType);
        if (assetId) {
          for (const tag of autoTags) {
            attachTagToAsset(assetId, tag.id);
          }
        }
      } catch (err) {
        console.error('Failed to import file:', fullPath, err);
      }

      current++;
      if (onProgress && (current % 3 === 0 || current === total)) {
        onProgress({
          folderId: folder!.id,
          folderName: folder!.display_name,
          current,
          total,
          done: false,
        });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, total)) }, () => worker()));

  markFolderScanned(folder.id, 1);
  saveDatabaseImmediate();

  if (onProgress) {
    onProgress({
      folderId: folder.id,
      folderName: folder.display_name,
      current: total,
      total,
      done: true,
    });
  }

  return { imported: total };
}
