import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, protocol, shell, Tray } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import {
  attachTagToAsset,
  batchAddTag,
  batchAddToFolder,
  batchUpdateAssets,
  cleanupEmptyTags,
  clearFolderAssets,
  createSmartFolder,
  createVirtualFolder,
  deleteSmartFolder,
  deleteTag,
  deleteVirtualFolder,
  detachTagFromAsset,
  emptyTrash,
  exportAllMetadata,
  findDuplicates,
  getDbFilePath,
  getOrCreateTag,
  getStats,
  initDatabase,
  listExtensions,
  listFolders,
  listLibraries,
  listSmartFolders,
  listTags,
  mergeAllDuplicates,
  mergeDuplicateGroup,
  mergeTags,
  queryAssets,
  reclassifyAudioTypes,
  removeLibrary,
  resetFalseBrokenAssets,
  saveDatabaseImmediate,
  scanBrokenAssets,
  setLibraryAutoWatch,
  trashBrokenAssets,
  updateAssetMeta,
  updateFolderMeta,
  updateSmartFolder,
  updateTag,
  upsertLibrary,
} from './db';
import {
  AiConfig,
  DEFAULT_AI_CONFIG,
  EDITOR_TAXONOMY,
  runLlmBatchTagging,
  runLocalAcousticTagging,
  testAiConnection,
} from './aiTagger';
import { AppSettings, readSettings, saveSettings } from './settings';
import { discoverEagleLibraries, importEagleLibrary } from './eagleImporter';
import {
  extractWaveformWithFfmpeg,
  importFoldersOnly,
  importSingleFile,
  probeAndSaveAssetMeta,
  scanFolderAssets,
  setThumbnailCacheDir,
} from './scanner';
import {
  MpvAudioController,
  MpvAudioPlayOptions,
  MpvVideoController,
  MpvVideoOpenOptions,
  findMpvPath,
  listMpvAudioDevices,
} from './mpvEngine';
import {
  exportAssetLrc,
  getLyricsForAsset,
  importLyricsFromFile,
  listVideoSubtitles,
  loadSubtitleFromPath,
  loadVideoSubtitle,
  saveAssetLyrics,
  searchLyricCandidates,
} from './lyricsService';
import type { AssetLyricsData, AssetQuery, MediaType, SmartFolderRules, SubtitleTrackInfo } from './types';

// Ensure packaged FreeEagle.app always shares the existing userData directory (preserving all indexed assets & AI config)
app.setName('FreeEagle');
app.setPath('userData', path.join(app.getPath('appData'), 'free-eagle'));

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let trayPlayback = {
  assetId: null as number | null,
  mediaType: '' as string,
  title: '',
  subtitle: '',
  isPlaying: false,
  hasTrack: false,
  immersiveOpen: false,
  muted: false,
  loop: false,
};
let trayLyricsAssetId: number | null = null;
let trayLyricsData: AssetLyricsData | null = null;
let trayCurrentTime = 0;
let lastRenderedTrayTitle = '';
let cachedMenuBarSettings = {
  menuBarLyrics: true,
  menuBarLyricsBilingual: false,
  menuBarLyricsMaxChars: 24,
};

function syncCachedMenuBarSettings() {
  const s = readSettings(app.getPath('userData'));
  cachedMenuBarSettings = {
    menuBarLyrics: s.menuBarLyrics ?? true,
    menuBarLyricsBilingual: s.menuBarLyricsBilingual ?? false,
    menuBarLyricsMaxChars: s.menuBarLyricsMaxChars ?? 24,
  };
}

function truncateByVisualWidth(text: string, maxCjkChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const maxUnits = Math.max(12, maxCjkChars * 2);
  let units = 0;
  let out = '';
  for (const ch of clean) {
    const code = ch.codePointAt(0) || 0;
    const w = code > 0x2e80 ? 2 : 1;
    if (units + w > maxUnits) {
      return `${out.trimEnd()}…`;
    }
    units += w;
    out += ch;
  }
  return out;
}

function updateTrayLyricTitle() {
  if (process.platform !== 'darwin' || !tray || tray.isDestroyed()) return;
  const applyTitle = (title: string) => {
    if (title === lastRenderedTrayTitle) return;
    lastRenderedTrayTitle = title;
    tray?.setTitle(title);
  };

  if (
    !cachedMenuBarSettings.menuBarLyrics ||
    !trayPlayback.hasTrack ||
    (trayPlayback.mediaType !== 'music' && trayPlayback.mediaType !== 'sfx')
  ) {
    applyTitle('');
    return;
  }

  const fallbackTitle = trayLyricsData?.title || trayPlayback.title || 'FreeEagle';
  let rawText = fallbackTitle;
  let hasActiveLine = false;

  if (trayLyricsData?.synced && trayLyricsData.lines.length > 0) {
    const lines = trayLyricsData.lines;
    const effectiveTime = trayCurrentTime + (trayLyricsData.offsetMs || 0) / 1000;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time <= effectiveTime + 0.08) idx = i;
      else break;
    }
    if (idx >= 0) {
      const line = lines[idx];
      rawText =
        cachedMenuBarSettings.menuBarLyricsBilingual && line.translation
          ? `${line.text} · ${line.translation}`
          : line.text;
      hasActiveLine = true;
    }
  } else if (trayLyricsData?.instrumental) {
    rawText = `${fallbackTitle} · 纯音乐`;
  }

  const prefix = trayPlayback.isPlaying ? (hasActiveLine ? '' : '♪ ') : '⏸ ';
  const truncated = truncateByVisualWidth(rawText, cachedMenuBarSettings.menuBarLyricsMaxChars);
  applyTitle(truncated ? ` ${prefix}${truncated}` : '');
}

function ensureTrayLyricsLoaded(assetId: number | null, mediaType: string) {
  if (!assetId || (mediaType !== 'music' && mediaType !== 'sfx')) {
    trayLyricsAssetId = null;
    trayLyricsData = null;
    trayCurrentTime = 0;
    updateTrayLyricTitle();
    return;
  }
  if (trayLyricsAssetId === assetId) return;
  trayLyricsAssetId = assetId;
  trayLyricsData = null;
  trayCurrentTime = 0;
  updateTrayLyricTitle();

  if (!cachedMenuBarSettings.menuBarLyrics) return;
  const thumbDir = path.join(app.getPath('userData'), 'thumbnails');
  getLyricsForAsset(assetId, thumbDir, false)
    .then((data) => {
      if (trayLyricsAssetId === assetId) {
        trayLyricsData = data;
        updateTrayLyricTitle();
      }
    })
    .catch(() => {});
}

const activeWatchers = new Map<number, fs.FSWatcher>();
const mpvAudio = new MpvAudioController((state) => {
  mainWindow?.webContents.send('mpv:audio-state', state);
  if (state.assetId && state.assetId === trayLyricsAssetId && typeof state.currentTime === 'number') {
    trayCurrentTime = state.currentTime;
    updateTrayLyricTitle();
  }
});
const mpvVideo = new MpvVideoController();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.alac': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/opus',
    '.aiff': 'audio/aiff',
    '.aif': 'audio/aiff',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.m4v': 'video/x-m4v',
    '.avi': 'video/x-msvideo',
    '.ts': 'video/mp2t',
    '.m2ts': 'video/mp2t',
    '.flv': 'video/x-flv',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}

function toWebReadableStream(nodeStream: fs.ReadStream): ReadableStream {
  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
  return new ReadableStream({
    async start(controller) {
      const reader = webStream.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            break;
          }
          controller.enqueue(value);
        }
      } catch {
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

function registerMediaProtocol() {
  protocol.handle('media', (request) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get('path');
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('File not found', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const mimeType = getMimeType(filePath);
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        if (!match) {
          return new Response('Invalid Range', { status: 416 });
        }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;

        if (Number.isNaN(start) || Number.isNaN(end) || start >= fileSize || end < start) {
          return new Response('Range Not Satisfiable', {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}` },
          });
        }

        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        return new Response(toWebReadableStream(nodeStream), {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': mimeType,
          },
        });
      }

      const nodeStream = fs.createReadStream(filePath);
      return new Response(toWebReadableStream(nodeStream), {
        status: 200,
        headers: {
          'Content-Length': String(fileSize),
          'Accept-Ranges': 'bytes',
          'Content-Type': mimeType,
        },
      });
    } catch (err) {
      console.error('media:// error:', err);
      return new Response('Internal error', { status: 500 });
    }
  });
}

// Valid 16x16 blue PNG fallback (macOS startDrag silently fails if icon is empty or SVG)
const FALLBACK_DRAG_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAH0lEQVR4nGNgGAWjgP7gPwMDAwMjAyMAhK9aNQoAAAwAA///Z8sE6wAAAABJRU5ErkJggg==';

function createDragIcon() {
  const candidates = [
    path.join(process.resourcesPath || '', 'drag-icon.png'),
    path.join(__dirname, '../build/icon.png'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) {
        return img.resize({ width: 44, height: 44 });
      }
    }
  }
  return nativeImage.createFromDataURL(`data:image/png;base64,${FALLBACK_DRAG_PNG_BASE64}`);
}

function syncWatchers() {
  for (const watcher of activeWatchers.values()) {
    try {
      watcher.close();
    } catch {
      // ignore
    }
  }
  activeWatchers.clear();

  const libs = listLibraries();
  for (const lib of libs) {
    if (lib.auto_watch && fs.existsSync(lib.path)) {
      try {
        let debounce: NodeJS.Timeout | null = null;
        const watcher = fs.watch(lib.path, { recursive: true }, () => {
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(() => {
            importFoldersOnly(lib.id, lib.path);
            mainWindow?.webContents.send('library:changed');
          }, 1500);
        });
        activeWatchers.set(lib.id, watcher);
      } catch (err) {
        console.warn('Auto-watch failed for', lib.path, err);
      }
    }
  }
}

function registerIpcHandlers() {
  // Libraries
  ipcMain.handle('libraries:list', () => listLibraries());

  ipcMain.handle('libraries:add-path', (_e, dirPath: string, defaultMediaType: MediaType = 'music') => {
    const name = path.basename(dirPath);
    const library = upsertLibrary(name, dirPath, defaultMediaType);
    const folders = importFoldersOnly(library.id, dirPath);
    return { library, folders };
  });

  ipcMain.handle('libraries:add-dialog', async (_e, defaultMediaType: MediaType = 'music') => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory'],
      title: '选择素材库根目录（仅导入文件夹结构，按需导入素材）',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const dirPath = result.filePaths[0];
    const name = path.basename(dirPath);
    const library = upsertLibrary(name, dirPath, defaultMediaType);
    const folders = importFoldersOnly(library.id, dirPath);
    return { library, folders };
  });

  ipcMain.handle('libraries:set-auto-watch', (_e, libraryId: number, autoWatch: boolean) => {
    setLibraryAutoWatch(libraryId, autoWatch ? 1 : 0);
    syncWatchers();
  });

  ipcMain.handle('libraries:remove', (_e, libraryId: number) => {
    removeLibrary(libraryId);
    syncWatchers();
  });

  // Folders
  ipcMain.handle('folders:list', (_e, libraryId?: number | null) => listFolders(libraryId));

  ipcMain.handle(
    'folders:create-virtual',
    (_e, libraryId: number, name: string, parentId?: number | null, color?: string) =>
      createVirtualFolder(libraryId, name, parentId ?? null, color || '#3b82f6')
  );

  ipcMain.handle('folders:update', (_e, folderId: number, patch: Record<string, unknown>) => {
    updateFolderMeta(folderId, patch);
  });

  ipcMain.handle('folders:delete-virtual', (_e, folderId: number) => {
    deleteVirtualFolder(folderId);
  });

  ipcMain.handle('folders:refresh-library', (_e, libraryId: number) => {
    const libs = listLibraries();
    const lib = libs.find((l) => l.id === libraryId);
    if (!lib) return [];
    return importFoldersOnly(lib.id, lib.path);
  });

  ipcMain.handle('folders:scan', async (_e, folderId: number) => {
    const libs = listLibraries();
    const folders = listFolders();
    const folder = folders.find((f) => f.id === folderId);
    const lib = folder ? libs.find((l) => l.id === folder.library_id) : undefined;

    return scanFolderAssets(folderId, lib?.default_media_type || 'music', (progress) => {
      mainWindow?.webContents.send('scan:progress', progress);
    });
  });

  ipcMain.handle('folders:clear', (_e, folderId: number) => {
    clearFolderAssets(folderId);
  });

  // Smart Folders
  ipcMain.handle('smart-folders:list', () => listSmartFolders());
  ipcMain.handle('smart-folders:create', (_e, name: string, color: string, rules: SmartFolderRules) =>
    createSmartFolder(name, color, rules)
  );
  ipcMain.handle('smart-folders:update', (_e, id: number, name: string, color: string, rules: SmartFolderRules) =>
    updateSmartFolder(id, name, color, rules)
  );
  ipcMain.handle('smart-folders:delete', (_e, id: number) => deleteSmartFolder(id));

  // Assets
  ipcMain.handle('assets:query', (_e, query: AssetQuery) => queryAssets(query));
  ipcMain.handle('assets:extensions', () => listExtensions());
  ipcMain.handle('assets:update', (_e, assetId: number, patch: Record<string, unknown>) => {
    updateAssetMeta(assetId, patch);
  });
  ipcMain.handle(
    'assets:batch-update',
    (_e, assetIds: number[], patch: { rating?: number; is_favorite?: number; is_deleted?: number }) => {
      batchUpdateAssets(assetIds, patch);
    }
  );
  ipcMain.handle('assets:batch-tag', (_e, assetIds: number[], tagName: string, groupName = '自定义') =>
    batchAddTag(assetIds, tagName, groupName)
  );
  ipcMain.handle('assets:batch-folder', (_e, assetIds: number[], folderId: number) => {
    batchAddToFolder(assetIds, folderId);
  });
  ipcMain.handle('assets:empty-trash', () => emptyTrash());
  ipcMain.handle('assets:duplicates', () => findDuplicates());
  ipcMain.handle('assets:merge-duplicates', (_e, keepAssetId: number, removeAssetIds: number[]) => {
    mergeDuplicateGroup(keepAssetId, removeAssetIds);
  });
  ipcMain.handle('assets:merge-all-duplicates', () => mergeAllDuplicates());
  ipcMain.handle('assets:scan-broken', () => scanBrokenAssets());
  ipcMain.handle('assets:trash-broken', (_e, ids?: number[]) => trashBrokenAssets(ids));
  ipcMain.handle('assets:probe-meta', (_e, assetId: number) => probeAndSaveAssetMeta(assetId));
  ipcMain.handle('audio:extract-waveform', (_e, filePath: string) => extractWaveformWithFfmpeg(filePath));

  // mpv High-Res Audio & Cinema Video Engine
  ipcMain.handle('mpv:status', () => {
    const mpvPath = findMpvPath();
    return { available: Boolean(mpvPath), path: mpvPath };
  });
  ipcMain.handle('mpv:audio-devices', () => listMpvAudioDevices());
  ipcMain.handle('mpv:audio-play', async (_e, assetId: number, filePath: string, opts?: MpvAudioPlayOptions) => {
    mpvVideo.close();
    return mpvAudio.playFile(assetId, filePath, opts);
  });
  ipcMain.handle('mpv:audio-pause', (_e, paused: boolean) => mpvAudio.setPaused(paused));
  ipcMain.handle('mpv:audio-seek', (_e, seconds: number) => mpvAudio.seek(seconds));
  ipcMain.handle('mpv:audio-volume', (_e, vol: number) => mpvAudio.setVolume(vol));
  ipcMain.handle('mpv:audio-muted', (_e, muted: boolean) => mpvAudio.setMuted(muted));
  ipcMain.handle('mpv:audio-loop', (_e, loop: boolean) => mpvAudio.setLoop(loop));
  ipcMain.handle('mpv:audio-speed', (_e, speed: number) => mpvAudio.setSpeed(speed));
  ipcMain.handle('mpv:audio-channel', (_e, mode: 'stereo' | 'left' | 'right' | 'mono') =>
    mpvAudio.setChannelMode(mode)
  );
  ipcMain.handle(
    'mpv:audio-reconfigure',
    (_e, device: string, exclusive: boolean, hqResample: boolean) =>
      mpvAudio.reconfigureAudio(device, exclusive, hqResample)
  );
  ipcMain.handle('mpv:audio-stop', () => mpvAudio.stop());
  ipcMain.handle('mpv:video-open', async (_e, filePath: string, title: string, opts?: MpvVideoOpenOptions) => {
    await mpvAudio.stop();
    return mpvVideo.open(filePath, title, opts);
  });
  ipcMain.handle('mpv:video-close', () => mpvVideo.close());

  // Lyrics & Video Subtitles
  ipcMain.handle('lyrics:get', async (_e, assetId: number, forceRefresh = false) => {
    const data = await getLyricsForAsset(assetId, path.join(app.getPath('userData'), 'thumbnails'), forceRefresh);
    if (data && assetId === trayLyricsAssetId) {
      trayLyricsData = data;
      updateTrayLyricTitle();
    }
    return data;
  });
  ipcMain.handle('lyrics:search', (_e, query: string, duration = 0) => searchLyricCandidates(query, duration));
  ipcMain.handle('lyrics:save', (_e, assetId: number, data: AssetLyricsData) => {
    saveAssetLyrics(assetId, data);
    if (assetId === trayLyricsAssetId) {
      trayLyricsData = data;
      updateTrayLyricTitle();
    }
  });
  ipcMain.handle('lyrics:export-lrc', (_e, assetId: number) => exportAssetLrc(assetId));
  ipcMain.handle('lyrics:import-dialog', async (_e, assetId: number) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      title: '导入本地歌词文件',
      filters: [{ name: 'Lyrics / Subtitles', extensions: ['lrc', 'txt', 'srt', 'vtt'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const data = importLyricsFromFile(assetId, res.filePaths[0]);
    if (data && assetId === trayLyricsAssetId) {
      trayLyricsData = data;
      updateTrayLyricTitle();
    }
    return data;
  });

  ipcMain.handle('subtitles:list', (_e, videoPath: string) => listVideoSubtitles(videoPath));
  ipcMain.handle('subtitles:load', (_e, videoPath: string, track: SubtitleTrackInfo) =>
    loadVideoSubtitle(videoPath, track)
  );
  ipcMain.handle('subtitles:import-dialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      title: '加载外挂字幕文件',
      filters: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'vtt'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return loadSubtitleFromPath(res.filePaths[0]);
  });
  ipcMain.handle('subtitles:load-path', (_e, filePath: string) => loadSubtitleFromPath(filePath));

  // AI Tagging Config & Runners (config stored locally in userData, never in source code)
  const getAiConfigPath = () => path.join(app.getPath('userData'), 'ai-config.json');
  const readAiConfig = (): AiConfig => {
    try {
      const p = getAiConfigPath();
      if (fs.existsSync(p)) {
        return { ...DEFAULT_AI_CONFIG, ...JSON.parse(fs.readFileSync(p, 'utf8')) };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_AI_CONFIG };
  };

  ipcMain.handle('ai:get-config', () => {
    const settings = readSettings(app.getPath('userData'));
    return {
      config: readAiConfig(),
      taxonomy: settings.customTaxonomy || EDITOR_TAXONOMY,
      defaultTaxonomy: EDITOR_TAXONOMY,
    };
  });
  ipcMain.handle('ai:save-config', (_e, config: AiConfig) => {
    fs.writeFileSync(getAiConfigPath(), JSON.stringify(config, null, 2));
  });
  ipcMain.handle('ai:test-connection', (_e, config?: AiConfig) => testAiConnection(config || readAiConfig()));
  ipcMain.handle('ai:run-acoustic', async (_e, assetIds: number[]) => {
    const res = await runLocalAcousticTagging(assetIds, (prog) => {
      mainWindow?.webContents.send('ai:progress', prog);
    });
    mainWindow?.webContents.send('library:changed');
    return res;
  });
  ipcMain.handle(
    'ai:run-llm',
    async (
      _e,
      options: { mediaType?: MediaType | 'all'; onlyUntagged?: boolean; limit?: number; assetIds?: number[] },
      overrideConfig?: AiConfig
    ) => {
      const cfg = overrideConfig || readAiConfig();
      const settings = readSettings(app.getPath('userData'));
      const res = await runLlmBatchTagging(
        cfg,
        { ...options, customTaxonomy: settings.customTaxonomy },
        (prog) => {
          mainWindow?.webContents.send('ai:progress', prog);
        }
      );
      mainWindow?.webContents.send('library:changed');
      return res;
    }
  );

  // Settings & Storage Management
  ipcMain.handle('settings:get', () => readSettings(app.getPath('userData')));
  ipcMain.handle('settings:save', (_e, patch: Partial<AppSettings>) => {
    const saved = saveSettings(app.getPath('userData'), patch);
    syncCachedMenuBarSettings();
    if (cachedMenuBarSettings.menuBarLyrics && trayPlayback.assetId && !trayLyricsData) {
      trayLyricsAssetId = null;
      ensureTrayLyricsLoaded(trayPlayback.assetId, trayPlayback.mediaType);
    }
    updateTrayLyricTitle();
    refreshSystemMenus();
    return saved;
  });
  ipcMain.handle('assets:reclassify-audio', (_e, sfxMaxDuration?: number) => {
    const settings = readSettings(app.getPath('userData'));
    const res = reclassifyAudioTypes(sfxMaxDuration ?? settings.sfxMaxDuration);
    mainWindow?.webContents.send('library:changed');
    return res;
  });

  ipcMain.handle('storage:info', () => {
    const userDataPath = app.getPath('userData');
    const dbPath = getDbFilePath();
    const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    const thumbDir = path.join(userDataPath, 'thumbnails');
    let thumbCacheBytes = 0;
    if (fs.existsSync(thumbDir)) {
      try {
        for (const f of fs.readdirSync(thumbDir)) {
          const st = fs.statSync(path.join(thumbDir, f));
          if (st.isFile()) thumbCacheBytes += st.size;
        }
      } catch {
        // ignore
      }
    }
    const findBin = (cands: string[]) => cands.find((c) => fs.existsSync(c)) || null;
    return {
      userDataPath,
      dbPath,
      dbSizeBytes,
      thumbCacheBytes,
      ffmpegPath: findBin(['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']),
      ffprobePath: findBin(['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe']),
      mpvPath: findMpvPath(),
    };
  });

  ipcMain.handle('storage:open-userdata', () => {
    shell.openPath(app.getPath('userData'));
  });

  ipcMain.handle('storage:backup-db', async () => {
    saveDatabaseImmediate();
    const dbPath = getDbFilePath();
    const dateStr = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: '备份 FreeEagle 素材库数据库',
      defaultPath: `FreeEagle-backup-${dateStr}.sqlite`,
      filters: [{ name: 'SQLite Database', extensions: ['sqlite'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.copyFileSync(dbPath, res.filePath);
    return { saved: true, path: res.filePath };
  });

  ipcMain.handle('storage:clear-thumbs', () => {
    const thumbDir = path.join(app.getPath('userData'), 'thumbnails');
    let removed = 0;
    if (fs.existsSync(thumbDir)) {
      for (const f of fs.readdirSync(thumbDir)) {
        try {
          fs.unlinkSync(path.join(thumbDir, f));
          removed++;
        } catch {
          // ignore
        }
      }
    }
    return removed;
  });

  ipcMain.handle('storage:export-metadata', async () => {
    const dateStr = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: '导出标签与剪辑备注 (JSON)',
      defaultPath: `FreeEagle-metadata-${dateStr}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    const data = exportAllMetadata();
    fs.writeFileSync(res.filePath, JSON.stringify(data, null, 2));
    return { saved: true, path: res.filePath, count: data.length };
  });

  const runEagleImport = (rootPath: string) => {
    const libs = discoverEagleLibraries(rootPath);
    let totalImported = 0;
    const names: string[] = [];
    for (const libPath of libs) {
      const res = importEagleLibrary(libPath, (progress) => {
        mainWindow?.webContents.send('scan:progress', progress);
      });
      totalImported += res.imported;
      names.push(res.libraryName);
    }
    mainWindow?.webContents.send('library:changed');
    return { imported: totalImported, libraries: names };
  };

  ipcMain.handle('eagle:import-path', (_e, rootPath: string) => runEagleImport(rootPath));

  ipcMain.handle('eagle:import-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory'],
      title: '选择 Eagle 素材库（.library 或包含 .library 的文件夹）',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return runEagleImport(result.filePaths[0]);
  });

  ipcMain.handle('assets:import-dropped', async (_e, droppedPaths: string[], targetFolderId?: number | null) => {
    let libs = listLibraries();
    let defaultLib = libs[0];
    if (!defaultLib) {
      const fallbackDir = path.join(app.getPath('userData'), 'imported');
      fs.mkdirSync(fallbackDir, { recursive: true });
      defaultLib = upsertLibrary('本地素材库', fallbackDir, 'music');
      libs = [defaultLib];
    }

    let imported = 0;
    for (const p of droppedPaths) {
      if (!fs.existsSync(p)) continue;
      const stat = fs.statSync(p);
      if (stat.isDirectory()) {
        const lib = upsertLibrary(path.basename(p), p, 'music');
        importFoldersOnly(lib.id, p);
        imported++;
      } else if (stat.isFile()) {
        let folderId = targetFolderId;
        if (!folderId) {
          const allFolders = listFolders();
          folderId = allFolders[0]?.id ?? createVirtualFolder(defaultLib.id, '拖入素材').id;
        }
        const id = await importSingleFile(p, defaultLib.id, folderId, 'music');
        if (id) imported++;
      }
    }
    saveDatabaseImmediate();
    return { imported };
  });

  ipcMain.handle('assets:paste-clipboard', async (_e, targetFolderId?: number | null) => {
    const img = clipboard.readImage();
    if (img.isEmpty()) return { imported: false };

    const clipDir = path.join(app.getPath('userData'), 'clipboard-images');
    fs.mkdirSync(clipDir, { recursive: true });
    const fileName = `剪贴板_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
    const filePath = path.join(clipDir, fileName);
    fs.writeFileSync(filePath, img.toPNG());

    const libs = listLibraries();
    const lib = libs[0] || upsertLibrary('剪贴板图片', clipDir, 'image');
    let folderId = targetFolderId;
    if (!folderId) {
      const existingClipFolder = listFolders().find((f) => f.path === clipDir);
      folderId = existingClipFolder?.id ?? createVirtualFolder(lib.id, '剪贴板收集', null, '#10b981').id;
    }

    const assetId = await importSingleFile(filePath, lib.id, folderId, 'image', ['剪贴板']);
    saveDatabaseImmediate();
    return { imported: Boolean(assetId), assetId: assetId ?? undefined };
  });

  // Tags
  ipcMain.handle('tags:list', (_e, mediaType?: MediaType | 'all') => listTags(mediaType));
  ipcMain.handle('tags:add-to-asset', (_e, assetId: number, tagName: string, groupName = '自定义') => {
    const tag = getOrCreateTag(tagName, groupName);
    attachTagToAsset(assetId, tag.id);
    return tag;
  });
  ipcMain.handle('tags:remove-from-asset', (_e, assetId: number, tagId: number) => {
    detachTagFromAsset(assetId, tagId);
  });
  ipcMain.handle('tags:update', (_e, tagId: number, patch: Record<string, unknown>) => {
    updateTag(tagId, patch);
  });
  ipcMain.handle('tags:merge', (_e, sourceTagId: number, targetTagId: number) => {
    mergeTags(sourceTagId, targetTagId);
  });
  ipcMain.handle('tags:cleanup-empty', () => cleanupEmptyTags());
  ipcMain.handle('tags:delete', (_e, tagId: number) => deleteTag(tagId));

  // Stats & OS
  ipcMain.handle('stats:get', () => getStats());

  ipcMain.handle('os:show-in-finder', (_e, filePath: string) => {
    if (fs.existsSync(filePath)) shell.showItemInFolder(filePath);
  });

  ipcMain.handle('os:open-path', (_e, filePath: string) => {
    if (fs.existsSync(filePath)) shell.openPath(filePath);
  });

  ipcMain.handle('os:copy-text', (_e, text: string) => {
    clipboard.writeText(text);
  });

  // macOS native copy file to clipboard (can paste directly into Finder / 剪映 / WeChat)
  ipcMain.handle('os:copy-file', (_e, filePath: string) => {
    return new Promise<boolean>((resolve) => {
      if (!fs.existsSync(filePath)) return resolve(false);
      const escaped = filePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      execFile('osascript', ['-e', `set the clipboard to POSIX file "${escaped}"`], (err) => {
        resolve(!err);
      });
    });
  });

  ipcMain.handle('window:minimize-to-tray', () => {
    hideWindowToTray();
  });

  ipcMain.on(
    'tray:update-playback',
    (
      _e,
      info: {
        assetId?: number | null;
        mediaType?: string;
        title?: string;
        subtitle?: string;
        isPlaying?: boolean;
        hasTrack?: boolean;
        immersiveOpen?: boolean;
        muted?: boolean;
        loop?: boolean;
      }
    ) => {
      trayPlayback = { ...trayPlayback, ...info };
      ensureTrayLyricsLoaded(trayPlayback.assetId, trayPlayback.mediaType);
      updateTrayLyricTitle();
      refreshSystemMenus();
    }
  );

  ipcMain.on('tray:update-time', (_e, assetId: number, currentTime: number) => {
    if (assetId === trayLyricsAssetId && Number.isFinite(currentTime)) {
      trayCurrentTime = currentTime;
      updateTrayLyricTitle();
    }
  });

  const dragIcon = createDragIcon();
  ipcMain.on('os:start-drag', (event, fileOrFiles: string | string[]) => {
    const list = (Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles]).filter(
      (p) => typeof p === 'string' && p.length > 0 && fs.existsSync(p)
    );
    if (list.length === 0) return;
    event.sender.startDrag({
      file: list[0],
      files: list,
      icon: dragIcon,
    });
  });
}

function loadTrayIcon(): Electron.NativeImage {
  const candidates = [
    path.join(process.resourcesPath || '', 'trayTemplate.png'),
    path.join(__dirname, '../build/trayTemplate.png'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) {
        img.setTemplateImage(true);
        return img;
      }
    }
  }
  const fallback = createDragIcon().resize({ width: 18, height: 18 });
  fallback.setTemplateImage(true);
  return fallback;
}

function isMainWindowVisible(): boolean {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized());
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
  if (process.platform === 'darwin') {
    app.focus({ steal: true });
  }
  refreshSystemMenus();
}

function hideWindowToTray() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
  refreshSystemMenus();
}

function toggleMainWindow() {
  if (isMainWindowVisible() && mainWindow?.isFocused()) {
    hideWindowToTray();
  } else {
    showMainWindow();
  }
}

function sendTrayCommand(cmd: string, ensureVisible = false) {
  if (ensureVisible) {
    showMainWindow();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:tray-command', cmd);
  }
}

function buildPlaybackHeaderLabel(): string {
  if (!trayPlayback.hasTrack || !trayPlayback.title) {
    return 'FreeEagle · 暂无播放曲目';
  }
  const prefix = trayPlayback.isPlaying ? '▶ 正在播放' : '⏸ 已暂停';
  const name = trayPlayback.title.length > 26 ? `${trayPlayback.title.slice(0, 26)}…` : trayPlayback.title;
  return `${prefix}：${name}`;
}

function buildSharedSystemMenuItems(): Electron.MenuItemConstructorOptions[] {
  const visible = isMainWindowVisible();
  return [
    {
      label: buildPlaybackHeaderLabel(),
      enabled: false,
    },
    { type: 'separator' },
    {
      label: visible ? '收起到顶部状态栏' : '显示 FreeEagle 主窗口',
      click: () => (visible ? hideWindowToTray() : showMainWindow()),
    },
    {
      label: trayPlayback.immersiveOpen ? '收起沉浸播放 / 歌词页' : '打开沉浸播放 / 歌词页',
      enabled: trayPlayback.hasTrack,
      click: () => sendTrayCommand('toggle-immersive', true),
    },
    {
      label: '状态栏显示实时歌词',
      type: 'checkbox',
      checked: cachedMenuBarSettings.menuBarLyrics,
      click: () => {
        const nextVal = !cachedMenuBarSettings.menuBarLyrics;
        const saved = saveSettings(app.getPath('userData'), { menuBarLyrics: nextVal });
        syncCachedMenuBarSettings();
        if (nextVal && trayPlayback.assetId && !trayLyricsData) {
          trayLyricsAssetId = null;
          ensureTrayLyricsLoaded(trayPlayback.assetId, trayPlayback.mediaType);
        }
        mainWindow?.webContents.send('settings:updated', saved);
        updateTrayLyricTitle();
        refreshSystemMenus();
      },
    },
    { type: 'separator' },
    {
      label: trayPlayback.isPlaying ? '暂停播放' : '继续播放',
      enabled: trayPlayback.hasTrack,
      click: () => sendTrayCommand('toggle-play'),
    },
    {
      label: '上一首',
      enabled: trayPlayback.hasTrack,
      click: () => sendTrayCommand('prev'),
    },
    {
      label: '下一首',
      enabled: trayPlayback.hasTrack,
      click: () => sendTrayCommand('next'),
    },
    {
      label: '单曲循环',
      type: 'checkbox',
      checked: trayPlayback.loop,
      enabled: trayPlayback.hasTrack,
      click: () => sendTrayCommand('toggle-loop'),
    },
    {
      label: '静音',
      type: 'checkbox',
      checked: trayPlayback.muted,
      click: () => sendTrayCommand('toggle-mute'),
    },
    { type: 'separator' },
    {
      label: '快速跳转素材库 (⌘J)',
      click: () => sendTrayCommand('quick-jump', true),
    },
    {
      label: '偏好设置... (⌘,)',
      click: () => sendTrayCommand('open-settings', true),
    },
  ];
}

function buildTrayMenu(): Electron.Menu {
  return Menu.buildFromTemplate([
    ...buildSharedSystemMenuItems(),
    { type: 'separator' },
    {
      label: '退出 FreeEagle',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function buildDockMenu(): Electron.Menu {
  return Menu.buildFromTemplate(buildSharedSystemMenuItems());
}

function refreshSystemMenus() {
  if (tray && !tray.isDestroyed()) {
    const tip =
      trayPlayback.hasTrack && trayPlayback.title
        ? `FreeEagle — ${trayPlayback.isPlaying ? '▶ ' : '⏸ '}${trayPlayback.title}`
        : 'FreeEagle · 本地媒体素材库';
    tray.setToolTip(tip);
  }
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setMenu(buildDockMenu());
  }
}

function setupTrayAndDock() {
  syncCachedMenuBarSettings();
  if (!tray) {
    tray = new Tray(loadTrayIcon());
    tray.on('click', () => toggleMainWindow());
    tray.on('right-click', () => {
      tray?.popUpContextMenu(buildTrayMenu());
    });
  }
  updateTrayLyricTitle();
  refreshSystemMenus();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: 'FreeEagle',
    backgroundColor: '#16171a',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && readSettings(app.getPath('userData')).closeToTray) {
      e.preventDefault();
      hideWindowToTray();
    }
  });

  mainWindow.on('minimize', () => {
    if (readSettings(app.getPath('userData')).minimizeToTray) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.restore();
      }
      hideWindowToTray();
    }
  });

  mainWindow.on('show', () => refreshSystemMenus());
  mainWindow.on('hide', () => refreshSystemMenus());
  mainWindow.on('closed', () => {
    mainWindow = null;
    refreshSystemMenus();
  });

  const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';
  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (fs.existsSync(path.join(__dirname, '../dist/index.html'))) {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }
}

app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  setThumbnailCacheDir(path.join(userData, 'thumbnails'));
  await initDatabase(userData);
  // Clear any false-positive "broken" marks from previous streaming bug on valid audio files
  resetFalseBrokenAssets();
  // One-time automatic fix for music assets previously misclassified as 'sfx'
  const startupSettings = readSettings(userData);
  if (!startupSettings.audioReclassifiedV1) {
    reclassifyAudioTypes(startupSettings.sfxMaxDuration);
    saveSettings(userData, { audioReclassifiedV1: true });
  }

  registerMediaProtocol();
  registerIpcHandlers();
  syncWatchers();
  createWindow();
  setupTrayAndDock();

  app.on('activate', () => {
    showMainWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  tray?.destroy();
  tray = null;
  mpvAudio.dispose();
  mpvVideo.dispose();
  for (const w of activeWatchers.values()) {
    try {
      w.close();
    } catch {
      // ignore
    }
  }
  saveDatabaseImmediate();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
