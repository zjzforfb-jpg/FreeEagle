import crypto from 'crypto';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { getAssetById, saveDatabaseImmediate, updateAssetMeta } from './db';
import type { AssetLyricsData, LyricCandidate, LyricLine, SubtitleTrackInfo } from './types';

const execFileAsync = promisify(execFile);

const FFPROBE_PATHS = ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe', 'ffprobe'];
const FFMPEG_PATHS = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg'];

function findBin(cands: string[], fallbackName: string): string | null {
  for (const p of cands) {
    if (p === fallbackName) return p;
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function readTextSmart(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buf.subarray(2));
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buf.subarray(2));
  }
  const clean =
    buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf;
  const utf8 = new TextDecoder('utf-8').decode(clean);
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('gb18030').decode(clean);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

/**
 * Parse standard/multi-timestamp LRC text and merge bilingual translation lines by closest timestamp.
 */
export function parseLrc(lrcText: string, tlyricText?: string): { lines: LyricLine[]; synced: boolean } {
  if (!lrcText || !lrcText.trim()) return { lines: [], synced: false };

  const parseRawLines = (raw: string): { entries: Array<{ time: number; text: string }>; hasTs: boolean } => {
    const entries: Array<{ time: number; text: string }> = [];
    let hasTs = false;
    let offsetSec = 0;

    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      const offsetMatch = line.match(/^\[offset:\s*(-?\d+)\s*\]$/i);
      if (offsetMatch) {
        offsetSec = parseInt(offsetMatch[1], 10) / 1000;
        continue;
      }

      if (/^\[(ti|ar|al|by|au|re|ve|kana|length):/i.test(line)) {
        continue;
      }

      const tsRegex = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      const times: number[] = [];
      let m: RegExpExecArray | null;
      while ((m = tsRegex.exec(line)) !== null) {
        hasTs = true;
        const mins = parseInt(m[1], 10);
        const secs = parseInt(m[2], 10);
        const fracRaw = m[3] || '0';
        const frac = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length);
        times.push(Math.max(0, mins * 60 + secs + frac + offsetSec));
      }

      if (times.length > 0) {
        const text = line.replace(tsRegex, '').trim();
        for (const t of times) {
          if (text && text !== '//') {
            entries.push({ time: Number(t.toFixed(3)), text });
          }
        }
      }
    }

    entries.sort((a, b) => a.time - b.time);
    return { entries, hasTs };
  };

  const main = parseRawLines(lrcText);
  if (!main.hasTs || main.entries.length === 0) {
    const plainLines = lrcText
      .split(/\r?\n/)
      .map((l) => l.replace(/\[[^\]]+\]/g, '').trim())
      .filter((l) => l && l !== '//')
      .map((text, idx) => ({ time: idx * 3, text }));
    return { lines: plainLines, synced: false };
  }

  let trEntries: Array<{ time: number; text: string }> = [];
  if (tlyricText && tlyricText.trim()) {
    trEntries = parseRawLines(tlyricText).entries;
  }

  const lines: LyricLine[] = main.entries.map((entry) => {
    let translation: string | undefined;
    if (trEntries.length > 0) {
      let bestDist = 0.45;
      let bestText: string | undefined;
      for (const tr of trEntries) {
        const d = Math.abs(tr.time - entry.time);
        if (d <= bestDist) {
          bestDist = d;
          bestText = tr.text;
        }
      }
      if (bestText && bestText !== entry.text) {
        translation = bestText;
      }
    }
    return { time: entry.time, text: entry.text, translation };
  });

  return { lines, synced: true };
}

function parseClockTime(str: string): number {
  const m = str.trim().match(/(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/);
  if (!m) return 0;
  const h = m[1] ? parseInt(m[1], 10) : 0;
  const min = parseInt(m[2], 10);
  const sec = parseInt(m[3], 10);
  const fracRaw = m[4];
  const ms = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length);
  return Number((h * 3600 + min * 60 + sec + ms).toFixed(3));
}

export function parseSubtitleText(content: string, ext: string): LyricLine[] {
  const lower = ext.toLowerCase();
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  if (lower === '.ass' || lower === '.ssa') {
    const cues: LyricLine[] = [];
    let startIdx = 1;
    let endIdx = 2;
    let textIdx = 9;

    for (const line of normalized.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('Format:')) {
        const cols = trimmed
          .slice(7)
          .split(',')
          .map((c) => c.trim().toLowerCase());
        const s = cols.indexOf('start');
        const e = cols.indexOf('end');
        const t = cols.indexOf('text');
        if (s >= 0) startIdx = s;
        if (e >= 0) endIdx = e;
        if (t >= 0) textIdx = t;
      } else if (trimmed.startsWith('Dialogue:')) {
        const parts = trimmed.slice(9).split(',');
        if (parts.length <= textIdx) continue;
        const time = parseClockTime(parts[startIdx]);
        const endTime = parseClockTime(parts[endIdx]);
        const rawText = parts.slice(textIdx).join(',');
        const cleanText = rawText
          .replace(/\{[^}]*\}/g, '')
          .replace(/\\N/gi, '\n')
          .replace(/\\h/g, ' ')
          .trim();
        if (cleanText) {
          cues.push({ time, endTime, text: cleanText });
        }
      }
    }
    return cues.sort((a, b) => a.time - b.time);
  }

  // SRT / VTT
  const cues: LyricLine[] = [];
  const blocks = normalized.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx < 0) continue;
    const timingLine = lines[timingIdx];
    const [left, right] = timingLine.split('-->');
    if (!left || !right) continue;
    const time = parseClockTime(left);
    const endTime = parseClockTime(right.split(/\s+/)[0] || right);
    const text = lines
      .slice(timingIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (text) {
      cues.push({ time, endTime, text });
    }
  }
  return cues.sort((a, b) => a.time - b.time);
}

export interface AudioTagProbeResult {
  title: string;
  artist: string;
  album: string;
  duration: number;
  embeddedLyrics: string;
  coverPath: string | null;
}

export async function extractAudioTagsAndCover(
  filePath: string,
  thumbCacheDir: string
): Promise<AudioTagProbeResult> {
  const result: AudioTagProbeResult = {
    title: '',
    artist: '',
    album: '',
    duration: 0,
    embeddedLyrics: '',
    coverPath: null,
  };
  if (!fs.existsSync(filePath)) return result;

  const ffprobe = findBin(FFPROBE_PATHS, 'ffprobe');
  const ffmpeg = findBin(FFMPEG_PATHS, 'ffmpeg');
  let hasAttachedPic = false;

  if (ffprobe) {
    try {
      const { stdout } = await execFileAsync(
        ffprobe,
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { timeout: 6000 }
      );
      const data = JSON.parse(stdout);
      const fmt = data.format || {};
      result.duration = parseFloat(fmt.duration || '0') || 0;

      const mergedTags: Record<string, string> = {};
      const addTags = (obj?: Record<string, unknown>) => {
        if (!obj) return;
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string' && v.trim()) {
            mergedTags[k.toLowerCase()] = v.trim();
          }
        }
      };
      addTags(fmt.tags);
      const streams: Array<Record<string, unknown>> = data.streams || [];
      for (const s of streams) {
        addTags(s.tags as Record<string, unknown> | undefined);
        const disp = s.disposition as Record<string, unknown> | undefined;
        if (s.codec_type === 'video' && (Number(disp?.attached_pic || 0) === 1 || String(s.codec_name || '') === 'mjpeg' || String(s.codec_name || '') === 'png')) {
          hasAttachedPic = true;
        }
      }

      result.title = mergedTags.title || '';
      result.artist = mergedTags.artist || mergedTags.album_artist || mergedTags.performer || '';
      result.album = mergedTags.album || '';

      for (const [k, v] of Object.entries(mergedTags)) {
        if (k === 'lyrics' || k.startsWith('lyrics-') || k.includes('uslt') || k.includes('unsyncedlyrics') || k === '©lyr') {
          result.embeddedLyrics = v;
          break;
        }
      }
    } catch {
      // ignore ffprobe errors
    }
  }

  if (hasAttachedPic && ffmpeg && thumbCacheDir) {
    try {
      fs.mkdirSync(thumbCacheDir, { recursive: true });
      const key = crypto.createHash('md5').update(filePath).digest('hex');
      const coverOut = path.join(thumbCacheDir, `cover_${key}.jpg`);
      if (!fs.existsSync(coverOut)) {
        await execFileAsync(
          ffmpeg,
          ['-y', '-v', 'error', '-i', filePath, '-an', '-vcodec', 'mjpeg', '-vframes', '1', coverOut],
          { timeout: 6000 }
        );
      }
      if (fs.existsSync(coverOut)) {
        result.coverPath = coverOut;
      }
    } catch {
      // ignore cover extraction failure
    }
  }

  return result;
}

export function cleanQueryMeta(
  fileName: string,
  tags?: { title?: string; artist?: string; album?: string }
): { title: string; artist: string; album: string } {
  if (tags?.title && tags.artist) {
    return {
      title: tags.title.trim(),
      artist: tags.artist.trim(),
      album: (tags.album || '').trim(),
    };
  }

  let cleaned = fileName
    .replace(/^(?:【\d+】|\[\d+\]|\d{1,3}[.\-_、\s]+)/, '')
    .replace(/[\[(](?:flac|wav|mp3|320k|hi-?res|24bit|96khz|192khz|无损|hq|sq|live)[\])]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  let title = tags?.title?.trim() || cleaned;
  let artist = tags?.artist?.trim() || '';

  if (!artist && /\s+[-—–]\s+/.test(cleaned)) {
    const parts = cleaned.split(/\s+[-—–]\s+/);
    if (parts.length >= 2) {
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }
  }

  return { title: title || fileName, artist, album: (tags?.album || '').trim() };
}

function findLocalSidecarLyrics(audioPath: string): { lrc: string; path: string } | null {
  const dir = path.dirname(audioPath);
  const base = path.basename(audioPath, path.extname(audioPath));
  for (const ext of ['.lrc', '.eslrc', '.txt']) {
    const cand = path.join(dir, `${base}${ext}`);
    if (fs.existsSync(cand)) {
      try {
        const text = readTextSmart(cand);
        if (text.trim()) return { lrc: text, path: cand };
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function scoreCandidate(
  cand: { title: string; artist: string; duration?: number; synced: boolean; hasTranslation?: boolean; instrumental?: boolean },
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): number {
  let score = 0;
  const norm = (s: string) => s.toLowerCase().replace(/[\s\-_()（）[\]【】]/g, '');
  const t1 = norm(targetTitle);
  const t2 = norm(cand.title);
  if (t1 && t2) {
    if (t1 === t2) score += 50;
    else if (t2.includes(t1) || t1.includes(t2)) score += 30;
  }

  const a1 = norm(targetArtist);
  const a2 = norm(cand.artist);
  if (a1 && a2) {
    if (a1 === a2) score += 35;
    else if (a2.includes(a1) || a1.includes(a2)) score += 20;
  }

  if (targetDuration > 0 && cand.duration && cand.duration > 0) {
    const diff = Math.abs(cand.duration - targetDuration);
    if (diff <= 1.5) score += 35;
    else if (diff <= 4) score += 22;
    else if (diff <= 8) score += 10;
    else if (diff > 20) score -= 25;
  }

  if (cand.synced) score += 25;
  if (cand.hasTranslation) score += 10;
  if (cand.instrumental) score += 5;
  return score;
}

async function queryLrclib(
  title: string,
  artist: string,
  album: string,
  duration: number
): Promise<LyricCandidate[]> {
  const results: LyricCandidate[] = [];
  const headers = { 'User-Agent': 'FreeEagle/1.2.0 (https://github.com/zjzforfb-jpg/FreeEagle)' };

  try {
    if (title && artist && duration > 0) {
      const url = new URL('https://lrclib.net/api/get');
      url.searchParams.set('track_name', title);
      url.searchParams.set('artist_name', artist);
      if (album) url.searchParams.set('album_name', album);
      url.searchParams.set('duration', String(Math.round(duration)));
      const res = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(5500) });
      if (res.ok) {
        const item = (await res.json()) as Record<string, unknown>;
        const lrc = String(item.syncedLyrics || item.plainLyrics || '');
        const synced = Boolean(item.syncedLyrics);
        const instrumental = Boolean(item.instrumental);
        if (lrc || instrumental) {
          results.push({
            id: `lrclib-${item.id}`,
            source: 'lrclib',
            title: String(item.trackName || title),
            artist: String(item.artistName || artist),
            album: String(item.albumName || ''),
            duration: Number(item.duration || 0),
            synced,
            instrumental,
            lrc,
            score: 120,
          });
        }
      }
    }
  } catch {
    // fallback to search
  }

  try {
    const q = [title, artist].filter(Boolean).join(' ').trim();
    if (!q) return results;
    const url = new URL('https://lrclib.net/api/search');
    url.searchParams.set('q', q);
    const res = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const arr = (await res.json()) as Array<Record<string, unknown>>;
      for (const item of arr.slice(0, 8)) {
        const id = `lrclib-${item.id}`;
        if (results.some((r) => r.id === id)) continue;
        const lrc = String(item.syncedLyrics || item.plainLyrics || '');
        const synced = Boolean(item.syncedLyrics);
        const instrumental = Boolean(item.instrumental);
        if (!lrc && !instrumental) continue;
        const candTitle = String(item.trackName || '');
        const candArtist = String(item.artistName || '');
        const candDur = Number(item.duration || 0);
        results.push({
          id,
          source: 'lrclib',
          title: candTitle,
          artist: candArtist,
          album: String(item.albumName || ''),
          duration: candDur,
          synced,
          instrumental,
          lrc,
          score: scoreCandidate({ title: candTitle, artist: candArtist, duration: candDur, synced, instrumental }, title, artist, duration),
        });
      }
    }
  } catch {
    // ignore
  }

  return results;
}

async function queryNetease(title: string, artist: string, duration: number): Promise<LyricCandidate[]> {
  const results: LyricCandidate[] = [];
  const q = [title, artist].filter(Boolean).join(' ').trim();
  if (!q) return results;

  const headers = {
    Referer: 'https://music.163.com/',
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  };

  try {
    const searchUrl = `https://music.163.com/api/search/get/web?s=${encodeURIComponent(q)}&type=1&offset=0&total=true&limit=6`;
    const searchRes = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(5500) });
    if (!searchRes.ok) return results;
    const json = (await searchRes.json()) as {
      result?: {
        songs?: Array<{
          id: number;
          name: string;
          duration?: number;
          artists?: Array<{ name: string }>;
          album?: { name: string };
        }>;
      };
    };

    const songs = json?.result?.songs || [];
    await Promise.all(
      songs.slice(0, 5).map(async (song) => {
        try {
          const lyrRes = await fetch(
            `https://music.163.com/api/song/lyric?id=${song.id}&lv=1&tv=1`,
            { headers, signal: AbortSignal.timeout(5000) }
          );
          if (!lyrRes.ok) return;
          const lyrJson = (await lyrRes.json()) as {
            lrc?: { lyric?: string };
            tlyric?: { lyric?: string };
          };
          const lrc = lyrJson?.lrc?.lyric || '';
          const tlyric = lyrJson?.tlyric?.lyric || '';
          if (!lrc.trim()) return;
          const candArtist = (song.artists || []).map((a) => a.name).join(' / ');
          const candDur = song.duration ? song.duration / 1000 : 0;
          const parsed = parseLrc(lrc, tlyric);
          const hasTranslation = Boolean(tlyric.trim());
          const isPureTagOnly = parsed.lines.length <= 2 && /纯音乐/.test(lrc);
          results.push({
            id: `netease-${song.id}`,
            source: 'netease',
            title: song.name,
            artist: candArtist,
            album: song.album?.name || '',
            duration: candDur,
            synced: parsed.synced,
            instrumental: isPureTagOnly,
            hasTranslation,
            lrc,
            tlyric: tlyric || undefined,
            score: scoreCandidate(
              {
                title: song.name,
                artist: candArtist,
                duration: candDur,
                synced: parsed.synced,
                hasTranslation,
                instrumental: isPureTagOnly,
              },
              title,
              artist,
              duration
            ),
          });
        } catch {
          // ignore single song fetch failure
        }
      })
    );
  } catch {
    // ignore NetEase search errors
  }

  return results;
}

export async function searchLyricCandidates(query: string, duration = 0): Promise<LyricCandidate[]> {
  const cleaned = cleanQueryMeta(query);
  const [lrclib, netease] = await Promise.all([
    queryLrclib(cleaned.title, cleaned.artist, '', duration),
    queryNetease(cleaned.title, cleaned.artist, duration),
  ]);
  return [...lrclib, ...netease].sort((a, b) => b.score - a.score);
}

export async function getLyricsForAsset(
  assetId: number,
  thumbCacheDir: string,
  forceRefresh = false
): Promise<AssetLyricsData | null> {
  const asset = getAssetById(assetId);
  if (!asset) return null;

  if (!forceRefresh && asset.lyrics_json) {
    try {
      const cached = JSON.parse(asset.lyrics_json) as AssetLyricsData;
      if (cached && Array.isArray(cached.lines)) {
        if ((!cached.coverPath || !fs.existsSync(cached.coverPath)) && fs.existsSync(asset.path)) {
          const probe = await extractAudioTagsAndCover(asset.path, thumbCacheDir);
          if (probe.coverPath) {
            cached.coverPath = probe.coverPath;
            if (!asset.thumbnail_path) updateAssetMeta(asset.id, { thumbnail_path: probe.coverPath });
          }
        }
        return cached;
      }
    } catch {
      // fallthrough to resolve
    }
  }

  const probe = fs.existsSync(asset.path)
    ? await extractAudioTagsAndCover(asset.path, thumbCacheDir)
    : { title: '', artist: '', album: '', duration: asset.duration, embeddedLyrics: '', coverPath: null };

  if (probe.coverPath && !asset.thumbnail_path) {
    updateAssetMeta(asset.id, { thumbnail_path: probe.coverPath });
  }

  const meta = cleanQueryMeta(asset.name, {
    title: probe.title,
    artist: probe.artist,
    album: probe.album,
  });
  const effectiveDuration = probe.duration || asset.duration || 0;

  // 1. Local sidecar .lrc/.txt
  if (fs.existsSync(asset.path)) {
    const sidecar = findLocalSidecarLyrics(asset.path);
    if (sidecar) {
      const parsed = parseLrc(sidecar.lrc);
      const data: AssetLyricsData = {
        assetId: asset.id,
        source: 'local',
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        coverPath: probe.coverPath || asset.thumbnail_path,
        synced: parsed.synced,
        instrumental: false,
        offsetMs: 0,
        lrc: sidecar.lrc,
        lines: parsed.lines,
      };
      saveAssetLyrics(asset.id, data);
      return data;
    }
  }

  // 2. Embedded lyrics tag inside audio file
  if (probe.embeddedLyrics) {
    const parsed = parseLrc(probe.embeddedLyrics);
    const data: AssetLyricsData = {
      assetId: asset.id,
      source: 'embedded',
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
      coverPath: probe.coverPath || asset.thumbnail_path,
      synced: parsed.synced,
      instrumental: false,
      offsetMs: 0,
      lrc: probe.embeddedLyrics,
      lines: parsed.lines,
    };
    saveAssetLyrics(asset.id, data);
    return data;
  }

  // 3. Online dual-source match (LRCLIB + NetEase)
  const [lrclib, netease] = await Promise.all([
    queryLrclib(meta.title, meta.artist, meta.album, effectiveDuration),
    queryNetease(meta.title, meta.artist, effectiveDuration),
  ]);
  const allCandidates = [...lrclib, ...netease].sort((a, b) => b.score - a.score);
  const best = allCandidates[0];

  if (best && best.score >= 25) {
    const parsed = parseLrc(best.lrc, best.tlyric);
    const data: AssetLyricsData = {
      assetId: asset.id,
      source: best.source,
      title: best.title || meta.title,
      artist: best.artist || meta.artist,
      album: best.album || meta.album,
      coverPath: probe.coverPath || asset.thumbnail_path,
      synced: parsed.synced,
      instrumental: Boolean(best.instrumental && parsed.lines.length === 0),
      offsetMs: 0,
      lrc: best.lrc,
      tlyric: best.tlyric,
      lines: parsed.lines,
    };
    saveAssetLyrics(asset.id, data);
    return data;
  }

  const fallback: AssetLyricsData = {
    assetId: asset.id,
    source: 'none',
    title: meta.title,
    artist: meta.artist,
    album: meta.album,
    coverPath: probe.coverPath || asset.thumbnail_path,
    synced: false,
    instrumental: false,
    offsetMs: 0,
    lrc: '',
    lines: [],
  };
  saveAssetLyrics(asset.id, fallback);
  return fallback;
}

export function saveAssetLyrics(assetId: number, data: AssetLyricsData): void {
  updateAssetMeta(assetId, { lyrics_json: JSON.stringify(data) });
  saveDatabaseImmediate();
}

export function exportAssetLrc(assetId: number): { saved: boolean; path?: string } {
  const asset = getAssetById(assetId);
  if (!asset || !asset.lyrics_json) return { saved: false };
  try {
    const data = JSON.parse(asset.lyrics_json) as AssetLyricsData;
    if (!data.lrc?.trim()) return { saved: false };
    const outPath = path.join(
      path.dirname(asset.path),
      `${path.basename(asset.path, path.extname(asset.path))}.lrc`
    );
    fs.writeFileSync(outPath, data.lrc, 'utf8');
    return { saved: true, path: outPath };
  } catch {
    return { saved: false };
  }
}

export function importLyricsFromFile(assetId: number, lrcPath: string): AssetLyricsData | null {
  const asset = getAssetById(assetId);
  if (!asset || !fs.existsSync(lrcPath)) return null;
  const content = readTextSmart(lrcPath);
  const ext = path.extname(lrcPath).toLowerCase();
  const isSub = ext === '.srt' || ext === '.vtt' || ext === '.ass' || ext === '.ssa';
  const lines = isSub ? parseSubtitleText(content, ext) : parseLrc(content).lines;
  const synced = isSub ? lines.length > 0 : parseLrc(content).synced;
  const data: AssetLyricsData = {
    assetId,
    source: 'local',
    title: asset.name,
    coverPath: asset.thumbnail_path,
    synced,
    instrumental: false,
    offsetMs: 0,
    lrc: content,
    lines,
  };
  saveAssetLyrics(assetId, data);
  return data;
}

// --- Video Subtitles ---

const SUB_EXTS = new Set(['.srt', '.ass', '.ssa', '.vtt']);
const BITMAP_SUB_CODECS = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']);

export async function listVideoSubtitles(videoPath: string): Promise<SubtitleTrackInfo[]> {
  const tracks: SubtitleTrackInfo[] = [];
  if (!videoPath || !fs.existsSync(videoPath)) return tracks;

  // 1. Sidecar subtitle files matching video basename prefix
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath, path.extname(videoPath)).toLowerCase();
  try {
    for (const name of fs.readdirSync(dir)) {
      const ext = path.extname(name).toLowerCase();
      if (!SUB_EXTS.has(ext)) continue;
      const stem = path.basename(name, ext).toLowerCase();
      if (stem === base || stem.startsWith(`${base}.`) || stem.startsWith(`${base}_`) || stem.startsWith(`${base}-`)) {
        const full = path.join(dir, name);
        tracks.push({
          id: `ext:${full}`,
          kind: 'external',
          label: `外挂 · ${name}`,
          path: full,
        });
      }
    }
  } catch {
    // ignore dir read errors
  }

  // 2. Embedded subtitle streams via ffprobe
  const ffprobe = findBin(FFPROBE_PATHS, 'ffprobe');
  if (ffprobe) {
    try {
      const { stdout } = await execFileAsync(
        ffprobe,
        ['-v', 'quiet', '-print_format', 'json', '-select_streams', 's', '-show_streams', videoPath],
        { timeout: 6000 }
      );
      const data = JSON.parse(stdout);
      const streams: Array<Record<string, unknown>> = data.streams || [];
      streams.forEach((s, idx) => {
        const tags = (s.tags as Record<string, string>) || {};
        const codec = String(s.codec_name || '').toLowerCase();
        const lang = tags.language || '';
        const title = tags.title || '';
        const bitmapOnly = BITMAP_SUB_CODECS.has(codec);
        const parts = [`内嵌字幕 #${idx + 1}`, lang.toUpperCase(), title, codec.toUpperCase()].filter(Boolean);
        tracks.push({
          id: `emb:${s.index}`,
          kind: 'embedded',
          label: bitmapOnly ? `${parts.join(' · ')} (图形字幕需 mpv)` : parts.join(' · '),
          lang,
          codec,
          streamIndex: Number(s.index),
          bitmapOnly,
        });
      });
    } catch {
      // ignore ffprobe errors
    }
  }

  return tracks;
}

export async function loadVideoSubtitle(videoPath: string, track: SubtitleTrackInfo): Promise<LyricLine[]> {
  if (track.kind === 'external' && track.path && fs.existsSync(track.path)) {
    const content = readTextSmart(track.path);
    return parseSubtitleText(content, path.extname(track.path));
  }

  if (track.kind === 'embedded' && track.streamIndex !== undefined && !track.bitmapOnly) {
    const ffmpeg = findBin(FFMPEG_PATHS, 'ffmpeg');
    if (!ffmpeg || !fs.existsSync(videoPath)) return [];
    try {
      const { stdout } = await execFileAsync(
        ffmpeg,
        ['-v', 'error', '-i', videoPath, '-map', `0:${track.streamIndex}`, '-f', 'webvtt', 'pipe:1'],
        { timeout: 25000, maxBuffer: 15 * 1024 * 1024 }
      );
      return parseSubtitleText(stdout, '.vtt');
    } catch {
      return [];
    }
  }

  return [];
}

export function loadSubtitleFromPath(filePath: string): { label: string; cues: LyricLine[] } | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();
  if (!SUB_EXTS.has(ext)) return null;
  const content = readTextSmart(filePath);
  const cues = parseSubtitleText(content, ext);
  return {
    label: `外挂 · ${path.basename(filePath)}`,
    cues,
  };
}
