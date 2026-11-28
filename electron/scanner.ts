import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  attachTagToAsset,
  detectBrokenReason,
  getFolderById,
  getOrCreateTag,
  markFolderScanned,
  saveDatabaseImmediate,
  upsertAsset,
  upsertFolder,
} from './db';
import { Folder, MediaType, ScanProgress } from './types';

const execFileAsync = promisify(execFile);

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.aiff', '.wma']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm', '.m4v']);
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

async function probeMediaMeta(filePath: string): Promise<{
  duration: number;
  bitrate: number;
  sample_rate: number;
  width: number;
  height: number;
}> {
  const ffprobe = getBin(FFPROBE_PATHS, 'ffprobe');
  if (!ffprobe) return { duration: 0, bitrate: 0, sample_rate: 0, width: 0, height: 0 };
  try {
    const { stdout } = await execFileAsync(
      ffprobe,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { timeout: 6000 }
    );
    const data = JSON.parse(stdout);
    const format = data.format || {};
    const streams: Array<Record<string, unknown>> = data.streams || [];
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const videoStream = streams.find((s) => s.codec_type === 'video');

    return {
      duration: parseFloat(format.duration || '0') || 0,
      bitrate: Math.round((parseInt(format.bit_rate || '0', 10) || 0) / 1000),
      sample_rate: parseInt(String(audioStream?.sample_rate || '0'), 10) || 0,
      width: Number(videoStream?.width || 0),
      height: Number(videoStream?.height || 0),
    };
  } catch {
    return { duration: 0, bitrate: 0, sample_rate: 0, width: 0, height: 0 };
  }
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
      ? { duration: 0, bitrate: 0, sample_rate: 0, width: 0, height: 0 }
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
    width: meta.width,
    height: meta.height,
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
