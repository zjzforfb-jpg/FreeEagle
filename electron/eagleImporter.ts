import fs from 'fs';
import path from 'path';
import {
  attachTagToAsset,
  getOrCreateTag,
  runInTransaction,
  saveDatabaseImmediate,
  upsertAsset,
  upsertFolder,
  upsertLibrary,
} from './db';
import { detectMediaType } from './scanner';
import type { MediaType, ScanProgress } from './types';

interface EagleFolderNode {
  id: string;
  name: string;
  tags?: string[];
  children?: EagleFolderNode[];
}

interface EagleItemMeta {
  id: string;
  name: string;
  size?: number;
  mtime?: number;
  ext: string;
  tags?: string[];
  folders?: string[];
  isDeleted?: boolean;
  star?: number;
  annotation?: string;
  width?: number;
  height?: number;
  duration?: number;
  bpm?: number;
  palettes?: Array<{ color: [number, number, number]; ratio?: number }>;
}

/**
 * Recursively find all *.library directories inside a given root path (or return itself if it ends with .library)
 */
export function discoverEagleLibraries(rootPath: string): string[] {
  if (!fs.existsSync(rootPath)) return [];
  if (rootPath.endsWith('.library') && fs.existsSync(path.join(rootPath, 'metadata.json'))) {
    return [rootPath];
  }
  const found: string[] = [];
  function walk(dir: string, depth: number) {
    if (depth > 3) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.name.endsWith('.library') && fs.existsSync(path.join(full, 'metadata.json'))) {
        found.push(full);
      } else {
        walk(full, depth + 1);
      }
    }
  }
  walk(rootPath, 0);
  return found;
}

function cleanEagleFolderTag(name: string): string {
  // Collapse numbered splits like "搞笑配音素材 (12)" -> "搞笑配音素材"
  return name.replace(/\s*[\(（]\d+[\)）]\s*$/, '').trim();
}

function rgbArrayToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Accurate audio classification between 'music' and 'sfx'.
 * Explicitly prioritizes music keywords (背景音乐, BGM, 伴奏, 原声, 电音, etc.) over library names like "搞笑素材".
 */
export function classifyAudioType(
  name: string,
  contextText: string,
  duration: number,
  sfxMaxDuration = 20
): MediaType {
  const combined = `${name} ${contextText}`;
  const isExplicitMusic =
    /背景音乐|bgm|伴奏|原声|配乐|纯音乐|轻音乐|钢琴曲|吉他曲|dj|电音|舞曲|ost/i.test(combined) &&
    !/音效/i.test(name);
  if (isExplicitMusic) return 'music';

  const isExplicitSfx =
    /音效|配音|铃声|脚步声|笑声|猫叫|狗叫|拟声|asmr|转场|sfx|爱给网|人声|鼓掌|掌声|尖叫|警笛/i.test(combined);
  if (isExplicitSfx) return 'sfx';

  if (duration > 0 && duration <= sfxMaxDuration) return 'sfx';
  return 'music';
}

/**
 * Lossless in-place importer for native Eagle .library packages.
 * Reads JSON metadata directly (no file copying, no ffprobe overhead — imports 23,000+ items in seconds).
 */
export function importEagleLibrary(
  eagleLibPath: string,
  onProgress?: (progress: ScanProgress) => void
): { imported: number; libraryName: string } {
  const libName = path.basename(eagleLibPath, '.library');
  const metaPath = path.join(eagleLibPath, 'metadata.json');
  const imagesDir = path.join(eagleLibPath, 'images');

  if (!fs.existsSync(metaPath) || !fs.existsSync(imagesDir)) {
    throw new Error(`无效的 Eagle 素材库目录：${eagleLibPath}`);
  }

  // 1. Parse Eagle folder tree from metadata.json
  const libMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const eagleFolderMap = new Map<string, { name: string; cleanTag: string; rootTag: string }>();

  function indexFolders(nodes: EagleFolderNode[], rootName?: string) {
    for (const node of nodes || []) {
      const clean = cleanEagleFolderTag(node.name);
      const top = rootName || clean;
      eagleFolderMap.set(node.id, { name: node.name, cleanTag: clean, rootTag: top });
      if (node.children && node.children.length > 0) {
        indexFolders(node.children, top);
      }
    }
  }
  indexFolders(libMeta.folders || []);

  // 2. Register library & single root folder in Free-eagle (keeps sidebar clean!)
  const library = upsertLibrary(`Eagle · ${libName}`, eagleLibPath, 'sfx');
  const rootFolder = upsertFolder({
    library_id: library.id,
    parent_id: null,
    name: libName,
    display_name: `Eagle · ${libName}`,
    path: eagleLibPath,
    sort_order: 1000,
    file_count_preview: 0,
    scanned: 1,
  });

  // 3. Scan images/*.info directories
  const infoDirs = fs
    .readdirSync(imagesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.endsWith('.info'));

  const total = infoDirs.length;
  let imported = 0;

  // In-memory tag cache to avoid repeated SQL SELECTs during bulk transaction
  const tagIdCache = new Map<string, number>();
  const getTagId = (name: string, group: string): number => {
    const key = name.trim();
    const cached = tagIdCache.get(key);
    if (cached) return cached;
    const t = getOrCreateTag(key, group, undefined, true);
    tagIdCache.set(key, t.id);
    return t.id;
  };

  // Add library-level source tag so user can instantly filter all items from this Eagle library
  const libTagId = getTagId(libName, 'Eagle库');

  // Batch in chunks of 1500 inside SQLite transactions for blazing speed + smooth progress reporting
  const CHUNK_SIZE = 1500;
  for (let start = 0; start < total; start += CHUNK_SIZE) {
    const chunk = infoDirs.slice(start, start + CHUNK_SIZE);

    runInTransaction(() => {
      for (const dirEntry of chunk) {
        const infoPath = path.join(imagesDir, dirEntry.name);
        const itemMetaPath = path.join(infoPath, 'metadata.json');
        if (!fs.existsSync(itemMetaPath)) continue;

        let item: EagleItemMeta;
        try {
          item = JSON.parse(fs.readFileSync(itemMetaPath, 'utf8'));
        } catch {
          continue;
        }
        if (item.isDeleted) continue;

        const ext = (item.ext || '').toLowerCase();
        const expectedFile = path.join(infoPath, `${item.name}.${item.ext}`);
        let actualFile = fs.existsSync(expectedFile) ? expectedFile : '';

        // Fallback: locate main file in .info folder if filename differs slightly
        if (!actualFile) {
          try {
            const files = fs.readdirSync(infoPath);
            const match = files.find(
              (f) => f !== 'metadata.json' && !f.includes('_thumbnail.') && !f.startsWith('.')
            );
            if (match) actualFile = path.join(infoPath, match);
          } catch {
            continue;
          }
        }
        if (!actualFile) continue;

        const actualExt = path.extname(actualFile) || `.${ext}`;
        const rawDuration = Number(item.duration || 0);

        const folderNames = (item.folders || [])
          .map((fid) => eagleFolderMap.get(fid)?.cleanTag || '')
          .filter(Boolean);
        const tagText = Array.isArray(item.tags) ? item.tags.join(' ') : '';
        const fallbackAudio = classifyAudioType(
          item.name || '',
          `${folderNames.join(' ')} ${tagText}`,
          rawDuration
        );

        const mediaType = detectMediaType(actualExt, fallbackAudio);
        if (!mediaType) continue;

        // Reuse Eagle's pre-generated thumbnail if present!
        const thumbPng = path.join(infoPath, `${item.name}_thumbnail.png`);
        const thumbJpg = path.join(infoPath, `${item.name}_thumbnail.jpg`);
        const thumbnail_path = fs.existsSync(thumbPng)
          ? thumbPng
          : fs.existsSync(thumbJpg)
          ? thumbJpg
          : null;

        // Convert Eagle palettes to HEX array for color search
        let colors_json: string | null = null;
        if (Array.isArray(item.palettes) && item.palettes.length > 0) {
          const hexes = item.palettes
            .slice(0, 5)
            .filter((p) => Array.isArray(p.color) && p.color.length >= 3)
            .map((p) => rgbArrayToHex(p.color));
          if (hexes.length > 0) colors_json = JSON.stringify(hexes);
        }

        const assetId = upsertAsset({
          library_id: library.id,
          folder_id: rootFolder.id,
          path: actualFile,
          name: item.name || path.basename(actualFile, actualExt),
          ext: actualExt.replace('.', '').toLowerCase(),
          media_type: mediaType,
          size: Number(item.size || 0),
          hash: `eagle:${item.id}`,
          duration: rawDuration,
          bitrate: 0,
          sample_rate: 0,
          width: Number(item.width || 0),
          height: Number(item.height || 0),
          bpm: Math.round(Number(item.bpm || 0)),
          rating: Number(item.star || 0),
          notes: item.annotation || '',
          is_broken: 0,
          thumbnail_path,
          colors_json,
          mtime: Number(item.mtime || Date.now()),
        });

        // Attach library tag + Eagle native tags + Eagle folder tags
        attachTagToAsset(assetId, libTagId, true);
        if (Array.isArray(item.tags)) {
          for (const t of item.tags) {
            if (t && t.trim()) attachTagToAsset(assetId, getTagId(t, 'Eagle标签'), true);
          }
        }
        const addedFolderTags = new Set<string>();
        for (const fid of item.folders || []) {
          const info = eagleFolderMap.get(fid);
          if (!info) continue;
          if (info.rootTag && !addedFolderTags.has(info.rootTag)) {
            addedFolderTags.add(info.rootTag);
            attachTagToAsset(assetId, getTagId(info.rootTag, '分类'), true);
          }
          if (info.cleanTag && info.cleanTag !== info.rootTag && !addedFolderTags.has(info.cleanTag)) {
            addedFolderTags.add(info.cleanTag);
            attachTagToAsset(assetId, getTagId(info.cleanTag, '分类'), true);
          }
        }

        imported++;
      }
    });

    if (onProgress) {
      onProgress({
        folderId: rootFolder.id,
        folderName: `Eagle · ${libName}`,
        current: Math.min(start + chunk.length, total),
        total,
        done: false,
      });
    }
  }

  saveDatabaseImmediate();

  if (onProgress) {
    onProgress({
      folderId: rootFolder.id,
      folderName: `Eagle · ${libName}`,
      current: total,
      total,
      done: true,
    });
  }

  return { imported, libraryName: libName };
}
