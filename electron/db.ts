import fs from 'fs';
import path from 'path';
import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import {
  AppStats,
  Asset,
  AssetMarker,
  AssetQuery,
  BrokenAssetInfo,
  DuplicateGroup,
  Folder,
  Library,
  MediaType,
  SmartFolder,
  SmartFolderRules,
  Tag,
} from './types';

let db: SqlJsDatabase | null = null;
let dbFilePath = '';
let saveTimer: NodeJS.Timeout | null = null;
let isSaving = false;
let pendingSaveAgain = false;

// Short-lived cache for library online status (avoid repeated sync disk stat on external drives)
const onlineCache = new Map<string, { ok: boolean; ts: number }>();
function checkOnlineCached(dirPath: string): boolean {
  const now = Date.now();
  const cached = onlineCache.get(dirPath);
  if (cached && now - cached.ts < 8000) return cached.ok;
  const ok = fs.existsSync(dirPath);
  onlineCache.set(dirPath, { ok, ts: now });
  return ok;
}

function safeAddColumn(table: string, columnDef: string) {
  try {
    getDb().run(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`);
  } catch {
    // already exists
  }
}

export async function initDatabase(userDataPath: string): Promise<void> {
  dbFilePath = path.join(userDataPath, 'free-eagle.sqlite');
  const SQL = await initSqlJs();

  if (fs.existsSync(dbFilePath)) {
    const fileBuffer = fs.readFileSync(dbFilePath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS libraries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      default_media_type TEXT NOT NULL DEFAULT 'music',
      auto_watch INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      library_id INTEGER NOT NULL,
      parent_id INTEGER,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      auto_tags_json TEXT NOT NULL DEFAULT '[]',
      is_virtual INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      scanned INTEGER NOT NULL DEFAULT 0,
      file_count_preview INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      library_id INTEGER NOT NULL,
      folder_id INTEGER NOT NULL,
      path TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      ext TEXT NOT NULL,
      media_type TEXT NOT NULL DEFAULT 'music',
      size INTEGER NOT NULL DEFAULT 0,
      hash TEXT NOT NULL DEFAULT '',
      duration REAL NOT NULL DEFAULT 0,
      bitrate INTEGER NOT NULL DEFAULT 0,
      sample_rate INTEGER NOT NULL DEFAULT 0,
      bit_depth INTEGER NOT NULL DEFAULT 0,
      channels INTEGER NOT NULL DEFAULT 0,
      channel_layout TEXT NOT NULL DEFAULT '',
      audio_codec TEXT NOT NULL DEFAULT '',
      video_codec TEXT NOT NULL DEFAULT '',
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      fps REAL NOT NULL DEFAULT 0,
      hdr_type TEXT NOT NULL DEFAULT '',
      bpm INTEGER NOT NULL DEFAULT 0,
      waveform_json TEXT,
      colors_json TEXT,
      thumbnail_path TEXT,
      sprite_path TEXT,
      markers_json TEXT,
      lyrics_json TEXT,
      rating INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      is_broken INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      last_viewed_at INTEGER NOT NULL DEFAULT 0,
      mtime INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE,
      FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS asset_folders (
      asset_id INTEGER NOT NULL,
      folder_id INTEGER NOT NULL,
      PRIMARY KEY (asset_id, folder_id),
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE,
      FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS smart_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#8b5cf6',
      rules_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      group_name TEXT NOT NULL DEFAULT '默认',
      is_starred INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS asset_tags (
      asset_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (asset_id, tag_id),
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );
  `);

  // Seamless migrations for existing databases
  safeAddColumn('libraries', 'auto_watch INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('folders', "color TEXT NOT NULL DEFAULT '#3b82f6'");
  safeAddColumn('folders', "auto_tags_json TEXT NOT NULL DEFAULT '[]'");
  safeAddColumn('folders', 'is_virtual INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('assets', "hash TEXT NOT NULL DEFAULT ''");
  safeAddColumn('assets', 'colors_json TEXT');
  safeAddColumn('assets', 'thumbnail_path TEXT');
  safeAddColumn('assets', 'sprite_path TEXT');
  safeAddColumn('assets', 'markers_json TEXT');
  safeAddColumn('assets', 'lyrics_json TEXT');
  safeAddColumn('assets', 'is_deleted INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('assets', 'is_broken INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('assets', 'last_viewed_at INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('assets', 'bit_depth INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('assets', 'channels INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('assets', "channel_layout TEXT NOT NULL DEFAULT ''");
  safeAddColumn('assets', "audio_codec TEXT NOT NULL DEFAULT ''");
  safeAddColumn('assets', "video_codec TEXT NOT NULL DEFAULT ''");
  safeAddColumn('assets', 'fps REAL NOT NULL DEFAULT 0');
  safeAddColumn('assets', "hdr_type TEXT NOT NULL DEFAULT ''");
  safeAddColumn('tags', 'is_starred INTEGER NOT NULL DEFAULT 0');

  // High-performance indexes for 30,000+ assets
  db.run(`
    CREATE INDEX IF NOT EXISTS idx_assets_folder ON assets(folder_id);
    CREATE INDEX IF NOT EXISTS idx_assets_library ON assets(library_id);
    CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(media_type);
    CREATE INDEX IF NOT EXISTS idx_assets_name ON assets(name);
    CREATE INDEX IF NOT EXISTS idx_assets_deleted ON assets(is_deleted);
    CREATE INDEX IF NOT EXISTS idx_assets_broken ON assets(is_broken);
    CREATE INDEX IF NOT EXISTS idx_assets_viewed ON assets(last_viewed_at);
    CREATE INDEX IF NOT EXISTS idx_asset_tags_asset ON asset_tags(asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_tags_tag ON asset_tags(tag_id);
    CREATE INDEX IF NOT EXISTS idx_asset_folders_asset ON asset_folders(asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_folders_folder ON asset_folders(folder_id);
    CREATE INDEX IF NOT EXISTS idx_folders_library ON folders(library_id);
  `);

  const sfCount = queryOne<{ c: number }>('SELECT COUNT(*) as c FROM smart_folders')?.c || 0;
  if (sfCount === 0) {
    createSmartFolder('高分精选 (4★+)', '#f59e0b', { minRating: 4 });
    createSmartFolder('短视频快剪 (<1分钟)', '#10b981', { durationRange: 'short', mediaType: 'music' });
  }

  saveDatabaseImmediate();
}

export function runInTransaction<T>(fn: () => T): T {
  const database = getDb();
  database.run('BEGIN TRANSACTION');
  try {
    const result = fn();
    database.run('COMMIT');
    return result;
  } catch (err) {
    try {
      database.run('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

/**
 * Non-blocking debounced async persistence so clicking play / rating / tags never freezes UI
 */
export function scheduleSave(delayMs = 1800): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveDatabaseAsync();
  }, delayMs);
}

export async function saveDatabaseAsync(): Promise<void> {
  if (!db || !dbFilePath) return;
  if (isSaving) {
    pendingSaveAgain = true;
    return;
  }
  isSaving = true;
  try {
    const data = db.export();
    const tmpPath = `${dbFilePath}.tmp`;
    await fs.promises.writeFile(tmpPath, Buffer.from(data));
    await fs.promises.rename(tmpPath, dbFilePath);
  } catch (err) {
    console.error('Failed to async-persist SQLite DB:', err);
  } finally {
    isSaving = false;
    if (pendingSaveAgain) {
      pendingSaveAgain = false;
      saveDatabaseAsync();
    }
  }
}

export function saveDatabaseImmediate(): void {
  if (!db || !dbFilePath) return;
  try {
    const data = db.export();
    const tmpPath = `${dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, dbFilePath);
  } catch (err) {
    console.error('Failed to persist SQLite DB:', err);
  }
}

function getDb(): SqlJsDatabase {
  if (!db) throw new Error('Database not initialized');
  return db;
}

function queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
  const stmt = getDb().prepare(sql);
  stmt.bind(params as (string | number | null | Uint8Array)[]);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

function queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function runStmt(sql: string, params: unknown[] = []): void {
  const stmt = getDb().prepare(sql);
  stmt.run(params as (string | number | null | Uint8Array)[]);
  stmt.free();
}

// --- Color Helper ---

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return null;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return null;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function colorDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 9999;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const dbVal = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + dbVal * dbVal);
}

// --- Libraries ---

export function listLibraries(): Library[] {
  const libs = queryAll<Library>(`
    SELECT l.*,
      (SELECT COUNT(*) FROM folders f WHERE f.library_id = l.id AND f.is_virtual = 0) AS folder_count,
      (SELECT COUNT(*) FROM assets a WHERE a.library_id = l.id AND a.is_deleted = 0) AS asset_count
    FROM libraries l
    ORDER BY l.created_at ASC
  `);
  return libs.map((lib) => ({
    ...lib,
    is_online: checkOnlineCached(lib.path),
  }));
}

export function upsertLibrary(name: string, libPath: string, defaultMediaType: MediaType = 'music'): Library {
  const existing = queryOne<Library>('SELECT * FROM libraries WHERE path = ?', [libPath]);
  if (existing) return existing;

  runStmt(
    'INSERT INTO libraries (name, path, default_media_type, auto_watch, created_at) VALUES (?, ?, ?, 0, ?)',
    [name, libPath, defaultMediaType, Date.now()]
  );
  scheduleSave();
  return queryOne<Library>('SELECT * FROM libraries WHERE path = ?', [libPath])!;
}

export function setLibraryAutoWatch(libraryId: number, autoWatch: number): void {
  runStmt('UPDATE libraries SET auto_watch = ? WHERE id = ?', [autoWatch, libraryId]);
  scheduleSave();
}

export function removeLibrary(libraryId: number): void {
  runStmt('DELETE FROM libraries WHERE id = ?', [libraryId]);
  scheduleSave();
}

// --- Folders ---

export function listFolders(libraryId?: number | null): Folder[] {
  const sql = `
    SELECT f.*,
      (SELECT COUNT(*) FROM assets a WHERE a.is_deleted = 0 AND a.folder_id = f.id) AS asset_count
    FROM folders f
    ${libraryId ? 'WHERE f.library_id = ?' : ''}
    ORDER BY f.is_virtual DESC, f.sort_order ASC, f.display_name ASC
  `;
  const rows = queryAll<Folder>(sql, libraryId ? [libraryId] : []);
  // Do NOT call fs.existsSync per-folder here (slow on external USB drives!)
  return rows.map((f) => ({ ...f, is_online: true }));
}

export function getFolderById(folderId: number): Folder | null {
  const row = queryOne<Folder>(
    `SELECT f.*, (SELECT COUNT(*) FROM assets a WHERE a.is_deleted = 0 AND a.folder_id = f.id) AS asset_count
     FROM folders f WHERE f.id = ?`,
    [folderId]
  );
  if (!row) return null;
  return { ...row, is_online: row.is_virtual ? true : checkOnlineCached(row.path) };
}

export function upsertFolder(input: {
  library_id: number;
  parent_id: number | null;
  name: string;
  display_name: string;
  path: string;
  sort_order: number;
  file_count_preview: number;
  scanned?: number;
  is_virtual?: number;
}): Folder {
  const existing = queryOne<Folder>('SELECT * FROM folders WHERE path = ?', [input.path]);
  if (existing) {
    runStmt(
      'UPDATE folders SET display_name = ?, sort_order = ?, file_count_preview = ?, scanned = COALESCE(?, scanned) WHERE id = ?',
      [input.display_name, input.sort_order, input.file_count_preview, input.scanned ?? null, existing.id]
    );
    return queryOne<Folder>('SELECT * FROM folders WHERE id = ?', [existing.id])!;
  }

  runStmt(
    `INSERT INTO folders (library_id, parent_id, name, display_name, path, color, auto_tags_json, is_virtual, sort_order, scanned, file_count_preview, created_at)
     VALUES (?, ?, ?, ?, ?, '#3b82f6', '[]', ?, ?, ?, ?, ?)`,
    [
      input.library_id,
      input.parent_id,
      input.name,
      input.display_name,
      input.path,
      input.is_virtual ?? 0,
      input.sort_order,
      input.scanned ?? 0,
      input.file_count_preview,
      Date.now(),
    ]
  );
  return queryOne<Folder>('SELECT * FROM folders WHERE path = ?', [input.path])!;
}

export function createVirtualFolder(
  libraryId: number,
  name: string,
  parentId: number | null = null,
  color = '#3b82f6'
): Folder {
  const virtualPath = `virtual://${libraryId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  runStmt(
    `INSERT INTO folders (library_id, parent_id, name, display_name, path, color, auto_tags_json, is_virtual, sort_order, scanned, file_count_preview, created_at)
     VALUES (?, ?, ?, ?, ?, ?, '[]', 1, 0, 1, 0, ?)`,
    [libraryId, parentId, name, name, virtualPath, color, Date.now()]
  );
  scheduleSave();
  return queryOne<Folder>('SELECT * FROM folders WHERE path = ?', [virtualPath])!;
}

export function updateFolderMeta(
  folderId: number,
  patch: { display_name?: string; color?: string; auto_tags_json?: string; parent_id?: number | null }
): void {
  const fields: string[] = [];
  const params: unknown[] = [];
  if (patch.display_name !== undefined) {
    fields.push('display_name = ?');
    params.push(patch.display_name);
  }
  if (patch.color !== undefined) {
    fields.push('color = ?');
    params.push(patch.color);
  }
  if (patch.auto_tags_json !== undefined) {
    fields.push('auto_tags_json = ?');
    params.push(patch.auto_tags_json);
  }
  if (patch.parent_id !== undefined) {
    fields.push('parent_id = ?');
    params.push(patch.parent_id);
  }
  if (fields.length === 0) return;
  params.push(folderId);
  runStmt(`UPDATE folders SET ${fields.join(', ')} WHERE id = ?`, params);
  scheduleSave();
}

export function deleteVirtualFolder(folderId: number): void {
  runStmt('DELETE FROM folders WHERE id = ? AND is_virtual = 1', [folderId]);
  scheduleSave();
}

export function markFolderScanned(folderId: number, scanned = 1): void {
  runStmt('UPDATE folders SET scanned = ? WHERE id = ?', [scanned, folderId]);
  scheduleSave();
}

export function clearFolderAssets(folderId: number): void {
  runStmt('DELETE FROM assets WHERE folder_id = ?', [folderId]);
  runStmt('UPDATE folders SET scanned = 0 WHERE id = ?', [folderId]);
  scheduleSave();
}

// --- Smart Folders ---

export function listSmartFolders(): SmartFolder[] {
  const rows = queryAll<{ id: number; name: string; color: string; rules_json: string; created_at: number }>(
    'SELECT * FROM smart_folders ORDER BY created_at ASC'
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    rules: (() => {
      try {
        return JSON.parse(r.rules_json || '{}');
      } catch {
        return {};
      }
    })(),
    created_at: r.created_at,
  }));
}

export function createSmartFolder(name: string, color: string, rules: SmartFolderRules): SmartFolder {
  const now = Date.now();
  runStmt('INSERT INTO smart_folders (name, color, rules_json, created_at) VALUES (?, ?, ?, ?)', [
    name,
    color,
    JSON.stringify(rules),
    now,
  ]);
  scheduleSave();
  const row = queryOne<{ id: number; name: string; color: string; rules_json: string; created_at: number }>(
    'SELECT * FROM smart_folders ORDER BY id DESC LIMIT 1'
  )!;
  return { id: row.id, name: row.name, color: row.color, rules, created_at: row.created_at };
}

export function updateSmartFolder(id: number, name: string, color: string, rules: SmartFolderRules): void {
  runStmt('UPDATE smart_folders SET name = ?, color = ?, rules_json = ? WHERE id = ?', [
    name,
    color,
    JSON.stringify(rules),
    id,
  ]);
  scheduleSave();
}

export function deleteSmartFolder(id: number): void {
  runStmt('DELETE FROM smart_folders WHERE id = ?', [id]);
  scheduleSave();
}

// --- Tags ---

const TAG_PALETTE = [
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#f97316',
  '#6366f1',
];

export function listTags(mediaType?: MediaType | 'all'): Tag[] {
  if (mediaType && mediaType !== 'all') {
    return queryAll<Tag>(
      `
      SELECT t.*, COUNT(a.id) AS asset_count
      FROM tags t
      JOIN asset_tags at ON at.tag_id = t.id
      JOIN assets a ON a.id = at.asset_id AND a.is_deleted = 0 AND a.media_type = ?
      GROUP BY t.id
      HAVING asset_count > 0
      ORDER BY t.is_starred DESC, asset_count DESC, t.name ASC
    `,
      [mediaType]
    );
  }
  return queryAll<Tag>(`
    SELECT t.*, COUNT(a.id) AS asset_count
    FROM tags t
    LEFT JOIN asset_tags at ON at.tag_id = t.id
    LEFT JOIN assets a ON a.id = at.asset_id AND a.is_deleted = 0
    GROUP BY t.id
    ORDER BY t.is_starred DESC, asset_count DESC, t.name ASC
  `);
}

export function getOrCreateTag(name: string, groupName = '场景', color?: string, deferSave = false): Tag {
  const trimmed = name.trim();
  const existing = queryOne<Tag>('SELECT * FROM tags WHERE name = ?', [trimmed]);
  if (existing) return existing;

  const hash = [...trimmed].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const chosenColor = color || TAG_PALETTE[hash % TAG_PALETTE.length];
  runStmt('INSERT INTO tags (name, color, group_name, is_starred) VALUES (?, ?, ?, 0)', [
    trimmed,
    chosenColor,
    groupName,
  ]);
  if (!deferSave) scheduleSave();
  return queryOne<Tag>('SELECT * FROM tags WHERE name = ?', [trimmed])!;
}

export function updateTag(
  tagId: number,
  patch: { name?: string; color?: string; group_name?: string; is_starred?: number }
): void {
  const fields: string[] = [];
  const params: unknown[] = [];
  if (patch.name !== undefined) {
    fields.push('name = ?');
    params.push(patch.name.trim());
  }
  if (patch.color !== undefined) {
    fields.push('color = ?');
    params.push(patch.color);
  }
  if (patch.group_name !== undefined) {
    fields.push('group_name = ?');
    params.push(patch.group_name.trim() || '默认');
  }
  if (patch.is_starred !== undefined) {
    fields.push('is_starred = ?');
    params.push(patch.is_starred);
  }
  if (fields.length === 0) return;
  params.push(tagId);
  runStmt(`UPDATE tags SET ${fields.join(', ')} WHERE id = ?`, params);
  scheduleSave();
}

export function mergeTags(sourceTagId: number, targetTagId: number): void {
  if (sourceTagId === targetTagId) return;
  runStmt(
    'INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) SELECT asset_id, ? FROM asset_tags WHERE tag_id = ?',
    [targetTagId, sourceTagId]
  );
  runStmt('DELETE FROM tags WHERE id = ?', [sourceTagId]);
  scheduleSave();
}

export function cleanupEmptyTags(): number {
  const before = queryOne<{ c: number }>('SELECT COUNT(*) as c FROM tags')?.c || 0;
  runStmt('DELETE FROM tags WHERE NOT EXISTS (SELECT 1 FROM asset_tags at WHERE at.tag_id = tags.id)');
  const after = queryOne<{ c: number }>('SELECT COUNT(*) as c FROM tags')?.c || 0;
  scheduleSave();
  return Math.max(0, before - after);
}

export function attachTagToAsset(assetId: number, tagId: number, deferSave = false): void {
  runStmt('INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) VALUES (?, ?)', [assetId, tagId]);
  if (!deferSave) scheduleSave();
}

export function detachTagFromAsset(assetId: number, tagId: number): void {
  runStmt('DELETE FROM asset_tags WHERE asset_id = ? AND tag_id = ?', [assetId, tagId]);
  scheduleSave();
}

export function deleteTag(tagId: number): void {
  runStmt('DELETE FROM tags WHERE id = ?', [tagId]);
  scheduleSave();
}

// --- Assets ---

export function upsertAsset(input: {
  library_id: number;
  folder_id: number;
  path: string;
  name: string;
  ext: string;
  media_type: MediaType;
  size: number;
  hash?: string;
  duration: number;
  bitrate: number;
  sample_rate: number;
  bit_depth?: number;
  channels?: number;
  channel_layout?: string;
  audio_codec?: string;
  video_codec?: string;
  width: number;
  height: number;
  fps?: number;
  hdr_type?: string;
  bpm?: number;
  rating?: number;
  notes?: string;
  is_broken?: number;
  thumbnail_path?: string | null;
  sprite_path?: string | null;
  colors_json?: string | null;
  mtime: number;
}): number {
  const existing = queryOne<{ id: number }>('SELECT id FROM assets WHERE path = ?', [input.path]);
  if (existing) {
    runStmt(
      `UPDATE assets SET name = ?, size = ?, hash = COALESCE(NULLIF(?, ''), hash),
        duration = ?, bitrate = ?, sample_rate = ?,
        bit_depth = COALESCE(NULLIF(?, 0), bit_depth),
        channels = COALESCE(NULLIF(?, 0), channels),
        channel_layout = COALESCE(NULLIF(?, ''), channel_layout),
        audio_codec = COALESCE(NULLIF(?, ''), audio_codec),
        video_codec = COALESCE(NULLIF(?, ''), video_codec),
        width = ?, height = ?,
        fps = COALESCE(NULLIF(?, 0), fps),
        hdr_type = COALESCE(NULLIF(?, ''), hdr_type),
        bpm = COALESCE(NULLIF(?, 0), bpm),
        is_broken = COALESCE(?, is_broken),
        thumbnail_path = COALESCE(?, thumbnail_path),
        sprite_path = COALESCE(?, sprite_path),
        colors_json = COALESCE(?, colors_json),
        mtime = ?, is_deleted = 0
       WHERE id = ?`,
      [
        input.name,
        input.size,
        input.hash || '',
        input.duration,
        input.bitrate,
        input.sample_rate,
        input.bit_depth || 0,
        input.channels || 0,
        input.channel_layout || '',
        input.audio_codec || '',
        input.video_codec || '',
        input.width,
        input.height,
        input.fps || 0,
        input.hdr_type || '',
        input.bpm || 0,
        input.is_broken ?? 0,
        input.thumbnail_path ?? null,
        input.sprite_path ?? null,
        input.colors_json ?? null,
        input.mtime,
        existing.id,
      ]
    );
    return existing.id;
  }

  runStmt(
    `INSERT INTO assets (library_id, folder_id, path, name, ext, media_type, size, hash, duration, bitrate, sample_rate, bit_depth, channels, channel_layout, audio_codec, video_codec, width, height, fps, hdr_type, bpm, rating, notes, is_broken, thumbnail_path, sprite_path, colors_json, mtime, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.library_id,
      input.folder_id,
      input.path,
      input.name,
      input.ext,
      input.media_type,
      input.size,
      input.hash || '',
      input.duration,
      input.bitrate,
      input.sample_rate,
      input.bit_depth || 0,
      input.channels || 0,
      input.channel_layout || '',
      input.audio_codec || '',
      input.video_codec || '',
      input.width,
      input.height,
      input.fps || 0,
      input.hdr_type || '',
      input.bpm || 0,
      input.rating || 0,
      input.notes || '',
      input.is_broken ?? 0,
      input.thumbnail_path ?? null,
      input.sprite_path ?? null,
      input.colors_json ?? null,
      input.mtime,
      Date.now(),
    ]
  );
  const created = queryOne<{ id: number }>('SELECT id FROM assets WHERE path = ?', [input.path])!;
  return created.id;
}

/**
 * Fast tag hydration using single tag dictionary + compact asset_tags scan
 */
function hydrateAssets(rows: Array<Omit<Asset, 'tags' | 'folder_ids'>>): Asset[] {
  if (rows.length === 0) return [];

  const allTags = queryAll<Tag>('SELECT id, name, color, group_name, is_starred FROM tags');
  const tagById = new Map<number, Tag>();
  for (const t of allTags) tagById.set(t.id, t);

  const wantedIds = new Set<number>(rows.map((r) => r.id));
  const tagMap = new Map<number, Tag[]>();

  // If small result set (< 400), query only those IDs; otherwise single fast index scan
  if (rows.length <= 400) {
    const idList = rows.map((r) => r.id).join(',');
    const links = queryAll<{ asset_id: number; tag_id: number }>(
      `SELECT asset_id, tag_id FROM asset_tags WHERE asset_id IN (${idList})`
    );
    for (const l of links) {
      const t = tagById.get(l.tag_id);
      if (!t) continue;
      let arr = tagMap.get(l.asset_id);
      if (!arr) {
        arr = [];
        tagMap.set(l.asset_id, arr);
      }
      arr.push(t);
    }
  } else {
    const links = queryAll<{ asset_id: number; tag_id: number }>('SELECT asset_id, tag_id FROM asset_tags');
    for (const l of links) {
      if (!wantedIds.has(l.asset_id)) continue;
      const t = tagById.get(l.tag_id);
      if (!t) continue;
      let arr = tagMap.get(l.asset_id);
      if (!arr) {
        arr = [];
        tagMap.set(l.asset_id, arr);
      }
      arr.push(t);
    }
  }

  return rows.map((row) => ({
    ...row,
    tags: tagMap.get(row.id) || [],
  }));
}

export function queryAssets(q: AssetQuery): Asset[] {
  const where: string[] = [];
  const params: unknown[] = [];

  where.push(q.trashOnly ? 'a.is_deleted = 1' : 'a.is_deleted = 0');
  if (q.hideBroken) {
    where.push('a.is_broken = 0');
  }

  if (q.libraryId) {
    where.push('a.library_id = ?');
    params.push(q.libraryId);
  }
  if (q.folderId) {
    where.push('(a.folder_id = ? OR EXISTS (SELECT 1 FROM asset_folders af WHERE af.asset_id = a.id AND af.folder_id = ?))');
    params.push(q.folderId, q.folderId);
  }
  if (q.mediaType && q.mediaType !== 'all') {
    where.push('a.media_type = ?');
    params.push(q.mediaType);
  }
  if (q.favoritesOnly) {
    where.push('a.is_favorite = 1');
  }
  if (q.untaggedOnly) {
    where.push('NOT EXISTS (SELECT 1 FROM asset_tags at2 WHERE at2.asset_id = a.id)');
  }
  if (q.recentOnly) {
    where.push('a.last_viewed_at > 0');
  }
  if (q.ext && q.ext !== 'all') {
    where.push('LOWER(a.ext) = ?');
    params.push(q.ext.toLowerCase());
  }
  if (q.tagIds && q.tagIds.length > 0) {
    if (q.tagMode === 'OR') {
      const placeholders = q.tagIds.map(() => '?').join(',');
      where.push(`EXISTS (SELECT 1 FROM asset_tags at3 WHERE at3.asset_id = a.id AND at3.tag_id IN (${placeholders}))`);
      params.push(...q.tagIds);
    } else {
      for (const tid of q.tagIds) {
        where.push('EXISTS (SELECT 1 FROM asset_tags at3 WHERE at3.asset_id = a.id AND at3.tag_id = ?)');
        params.push(tid);
      }
    }
  }
  if (q.excludeTagIds && q.excludeTagIds.length > 0) {
    const placeholders = q.excludeTagIds.map(() => '?').join(',');
    where.push(`NOT EXISTS (SELECT 1 FROM asset_tags at4 WHERE at4.asset_id = a.id AND at4.tag_id IN (${placeholders}))`);
    params.push(...q.excludeTagIds);
  }
  if (q.minRating && q.minRating > 0) {
    where.push('a.rating >= ?');
    params.push(q.minRating);
  }
  if (q.durationRange === 'short') {
    where.push('a.duration > 0 AND a.duration < 60');
  } else if (q.durationRange === 'medium') {
    where.push('a.duration >= 60 AND a.duration <= 180');
  } else if (q.durationRange === 'long') {
    where.push('a.duration > 180');
  }
  if (q.qualityFilter && q.qualityFilter !== 'all') {
    if (q.qualityFilter === 'hires') {
      where.push("(a.sample_rate > 48000 OR a.bit_depth >= 24 OR LOWER(a.ext) IN ('dsf', 'dff'))");
    } else if (q.qualityFilter === 'lossless') {
      where.push(
        "(LOWER(a.ext) IN ('flac', 'wav', 'aiff', 'aif', 'alac', 'ape', 'wv', 'dsf', 'dff') OR LOWER(a.audio_codec) IN ('flac', 'alac', 'ape', 'wavpack') OR LOWER(a.audio_codec) LIKE 'pcm_%' OR LOWER(a.audio_codec) LIKE 'dsd_%')"
      );
    } else if (q.qualityFilter === '4k') {
      where.push('(a.width >= 3840 OR a.height >= 2160)');
    } else if (q.qualityFilter === 'hdr') {
      where.push("a.hdr_type != ''");
    }
  }
  if (q.aspectRatio && q.aspectRatio !== 'all') {
    if (q.aspectRatio === 'landscape') where.push('a.width > 0 AND a.height > 0 AND a.width > a.height');
    if (q.aspectRatio === 'portrait') where.push('a.width > 0 AND a.height > 0 AND a.height > a.width');
    if (q.aspectRatio === 'square') where.push('a.width > 0 AND a.height > 0 AND ABS(a.width - a.height) <= 20');
  }
  if (q.search && q.search.trim()) {
    const terms = q.search.trim().split(/\s+/);
    for (const term of terms) {
      const like = `%${term}%`;
      where.push(`(
        a.name LIKE ? OR
        a.notes LIKE ? OR
        f.display_name LIKE ? OR
        EXISTS (
          SELECT 1 FROM asset_tags ats
          JOIN tags ts ON ts.id = ats.tag_id
          WHERE ats.asset_id = a.id AND ts.name LIKE ?
        )
      )`);
      params.push(like, like, like, like);
    }
  }

  const sortColMap: Record<string, string> = {
    name: 'a.name',
    duration: 'a.duration',
    rating: 'a.rating',
    size: 'a.size',
    created_at: 'a.created_at',
    last_viewed_at: 'a.last_viewed_at',
  };

  let orderBy = `${sortColMap[q.sortBy || 'name'] || 'a.name'} ${q.sortOrder === 'desc' ? 'DESC' : 'ASC'}`;
  let limitClause = '';
  if (q.recentOnly) {
    orderBy = 'a.last_viewed_at DESC';
    limitClause = 'LIMIT 300';
  }
  if (q.randomOrder) {
    orderBy = 'RANDOM()';
    limitClause = 'LIMIT 200';
  }

  const sql = `
    SELECT a.*, f.display_name AS folder_name
    FROM assets a
    LEFT JOIN folders f ON f.id = a.folder_id
    WHERE ${where.join(' AND ')}
    ORDER BY ${orderBy}
    ${limitClause}
  `;

  const rows = queryAll<Omit<Asset, 'tags' | 'folder_ids'>>(sql, params);
  let assets = hydrateAssets(rows);

  if (q.colorHex && q.colorHex.trim()) {
    const targetHex = q.colorHex.trim();
    assets = assets
      .map((asset) => {
        let bestDist = 9999;
        if (asset.colors_json) {
          try {
            const palette: string[] = JSON.parse(asset.colors_json);
            for (const c of palette) {
              const d = colorDistance(targetHex, c);
              if (d < bestDist) bestDist = d;
            }
          } catch {
            // ignore
          }
        }
        return { asset, bestDist };
      })
      .filter((x) => x.bestDist < 110)
      .sort((a, b) => a.bestDist - b.bestDist)
      .map((x) => x.asset);
  }

  return assets;
}

export function getAssetById(assetId: number): Asset | null {
  const row = queryOne<Omit<Asset, 'tags' | 'folder_ids'>>(
    `
    SELECT a.*, f.display_name AS folder_name
    FROM assets a
    LEFT JOIN folders f ON f.id = a.folder_id
    WHERE a.id = ?
  `,
    [assetId]
  );
  if (!row) return null;
  return hydrateAssets([row])[0] || null;
}

export function updateAssetMeta(
  assetId: number,
  patch: {
    name?: string;
    media_type?: MediaType;
    rating?: number;
    is_favorite?: number;
    is_deleted?: number;
    is_broken?: number;
    notes?: string;
    waveform_json?: string;
    colors_json?: string;
    markers_json?: string;
    lyrics_json?: string | null;
    thumbnail_path?: string | null;
    duration?: number;
    bitrate?: number;
    sample_rate?: number;
    bit_depth?: number;
    channels?: number;
    channel_layout?: string;
    audio_codec?: string;
    video_codec?: string;
    width?: number;
    height?: number;
    fps?: number;
    hdr_type?: string;
    bpm?: number;
    last_viewed_at?: number;
  }
): void {
  const fields: string[] = [];
  const params: unknown[] = [];

  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      fields.push(`${k} = ?`);
      params.push(v);
    }
  }
  if (fields.length === 0) return;
  params.push(assetId);
  runStmt(`UPDATE assets SET ${fields.join(', ')} WHERE id = ?`, params);

  // Use longer debounce when only updating last_viewed_at or waveform_json
  const isLightPatch = Object.keys(patch).every((k) => k === 'last_viewed_at' || k === 'waveform_json');
  scheduleSave(isLightPatch ? 5000 : 1200);
}

export function batchUpdateAssets(
  assetIds: number[],
  patch: { rating?: number; is_favorite?: number; is_deleted?: number; is_broken?: number; media_type?: MediaType }
): void {
  if (assetIds.length === 0) return;
  runInTransaction(() => {
    for (const id of assetIds) {
      const fields: string[] = [];
      const params: unknown[] = [];
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) {
          fields.push(`${k} = ?`);
          params.push(v);
        }
      }
      if (fields.length > 0) {
        params.push(id);
        runStmt(`UPDATE assets SET ${fields.join(', ')} WHERE id = ?`, params);
      }
    }
  });
  scheduleSave(1000);
}

export function batchAddTag(assetIds: number[], tagName: string, groupName = '自定义'): Tag {
  const tag = getOrCreateTag(tagName, groupName, undefined, true);
  runInTransaction(() => {
    for (const id of assetIds) {
      runStmt('INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) VALUES (?, ?)', [id, tag.id]);
    }
  });
  scheduleSave(1000);
  return tag;
}

export function batchAddToFolder(assetIds: number[], folderId: number): void {
  runInTransaction(() => {
    for (const id of assetIds) {
      runStmt('INSERT OR IGNORE INTO asset_folders (asset_id, folder_id) VALUES (?, ?)', [id, folderId]);
    }
  });
  const folder = getFolderById(folderId);
  if (folder?.auto_tags_json) {
    try {
      const autoTags: string[] = JSON.parse(folder.auto_tags_json);
      for (const tagName of autoTags) {
        if (tagName.trim()) batchAddTag(assetIds, tagName.trim(), '自动');
      }
    } catch {
      // ignore
    }
  }
  scheduleSave(1000);
}

export function emptyTrash(): void {
  runStmt('DELETE FROM assets WHERE is_deleted = 1');
  scheduleSave(500);
}

/**
 * Inspect file magic bytes to detect fake/HTML files disguised as MP3 or corrupted zero-duration audio
 */
export function detectBrokenReason(filePath: string, size: number, duration: number, mediaType: MediaType): string | null {
  if (!fs.existsSync(filePath)) return '文件不存在或硬盘未连接';
  if (size === 0) return '空文件 (0 B)';
  if (mediaType === 'music' || mediaType === 'sfx') {
    try {
      const fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(Math.min(256, size));
      fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      const head = buf.toString('utf8').trimStart().toLowerCase();
      if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<?xml') || head.startsWith('{')) {
        return '假音频文件（实际为 HTML/文本错误页）';
      }
    } catch {
      return '无法读取文件';
    }
    if (duration <= 0) return '音频损坏或无法解码 (时长 0s)';
  }
  return null;
}

export function scanBrokenAssets(): BrokenAssetInfo[] {
  const candidates = queryAll<{
    id: number;
    name: string;
    path: string;
    folder_name: string;
    size: number;
    duration: number;
    media_type: MediaType;
    is_broken: number;
  }>(`
    SELECT a.id, a.name, a.path, f.display_name AS folder_name, a.size, a.duration, a.media_type, a.is_broken
    FROM assets a
    LEFT JOIN folders f ON f.id = a.folder_id
    WHERE a.is_deleted = 0 AND (
      a.is_broken = 1 OR
      (a.media_type IN ('music', 'sfx') AND (a.duration <= 0 OR a.size < 120000))
    )
  `);

  const brokenList: BrokenAssetInfo[] = [];
  const brokenIds: number[] = [];

  for (const item of candidates) {
    const reason = detectBrokenReason(item.path, item.size, item.duration, item.media_type);
    if (reason) {
      brokenList.push({
        id: item.id,
        name: item.name,
        path: item.path,
        folder_name: item.folder_name || '',
        size: item.size,
        reason,
      });
      if (!item.is_broken) brokenIds.push(item.id);
    }
  }

  if (brokenIds.length > 0) {
    batchUpdateAssets(brokenIds, { is_broken: 1 });
  }

  return brokenList;
}

export function trashBrokenAssets(ids?: number[]): number {
  if (ids && ids.length > 0) {
    batchUpdateAssets(ids, { is_deleted: 1 });
    return ids.length;
  }
  const rows = queryAll<{ id: number }>('SELECT id FROM assets WHERE is_deleted = 0 AND is_broken = 1');
  if (rows.length > 0) {
    batchUpdateAssets(
      rows.map((r) => r.id),
      { is_deleted: 1 }
    );
  }
  return rows.length;
}

export function findDuplicates(): DuplicateGroup[] {
  const allRows = queryAll<Omit<Asset, 'tags' | 'folder_ids'>>(`
    SELECT a.*, f.display_name AS folder_name
    FROM assets a
    LEFT JOIN folders f ON f.id = a.folder_id
    WHERE a.is_deleted = 0 AND a.is_broken = 0
  `);

  const byHash = new Map<string, Array<Omit<Asset, 'tags' | 'folder_ids'>>>();
  const byNameDur = new Map<string, Array<Omit<Asset, 'tags' | 'folder_ids'>>>();

  for (const a of allRows) {
    if (a.hash) {
      const arr = byHash.get(a.hash) || [];
      arr.push(a);
      byHash.set(a.hash, arr);
    }
    const normName = a.name.toLowerCase().replace(/\s+/g, '');
    const durBucket = Math.round(a.duration);
    const key = `${normName}::${durBucket}`;
    const arr2 = byNameDur.get(key) || [];
    arr2.push(a);
    byNameDur.set(key, arr2);
  }

  const groups: DuplicateGroup[] = [];
  const seenIds = new Set<number>();

  for (const [hash, list] of byHash.entries()) {
    if (list.length > 1) {
      groups.push({ key: hash, reason: 'hash', assets: list.map((x) => ({ ...x, tags: [] })) });
      list.forEach((a) => seenIds.add(a.id));
    }
  }

  for (const [key, list] of byNameDur.entries()) {
    const remaining = list.filter((a) => !seenIds.has(a.id));
    if (remaining.length > 1) {
      groups.push({ key, reason: 'name_duration', assets: remaining.map((x) => ({ ...x, tags: [] })) });
    }
  }

  return groups;
}

export function mergeDuplicateGroup(keepAssetId: number, removeAssetIds: number[]): void {
  runInTransaction(() => {
    for (const remId of removeAssetIds) {
      if (remId === keepAssetId) continue;
      runStmt(
        'INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) SELECT ?, tag_id FROM asset_tags WHERE asset_id = ?',
        [keepAssetId, remId]
      );
      const remRow = queryOne<{ folder_id: number; rating: number; is_favorite: number }>(
        'SELECT folder_id, rating, is_favorite FROM assets WHERE id = ?',
        [remId]
      );
      if (remRow) {
        runStmt('INSERT OR IGNORE INTO asset_folders (asset_id, folder_id) VALUES (?, ?)', [
          keepAssetId,
          remRow.folder_id,
        ]);
        runStmt(
          'UPDATE assets SET rating = MAX(rating, ?), is_favorite = MAX(is_favorite, ?) WHERE id = ?',
          [remRow.rating || 0, remRow.is_favorite || 0, keepAssetId]
        );
      }
      runStmt('UPDATE assets SET is_deleted = 1 WHERE id = ?', [remId]);
    }
  });
  scheduleSave(800);
}

/**
 * One-click merge ALL duplicate groups: picks best quality/rated item per group, merges all tags/folders/stars/favorites
 */
export function mergeAllDuplicates(): { mergedGroups: number; removedCount: number } {
  const groups = findDuplicates();
  if (groups.length === 0) return { mergedGroups: 0, removedCount: 0 };

  let removedCount = 0;
  runInTransaction(() => {
    for (const g of groups) {
      // Pick the best asset to keep: highest rating -> favorite -> highest bitrate -> largest size
      const sorted = [...g.assets].sort((a, b) => {
        if (b.rating !== a.rating) return b.rating - a.rating;
        if (b.is_favorite !== a.is_favorite) return b.is_favorite - a.is_favorite;
        if (b.bitrate !== a.bitrate) return b.bitrate - a.bitrate;
        return b.size - a.size;
      });
      const keep = sorted[0];
      const remList = sorted.slice(1);

      for (const rem of remList) {
        runStmt(
          'INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) SELECT ?, tag_id FROM asset_tags WHERE asset_id = ?',
          [keep.id, rem.id]
        );
        runStmt('INSERT OR IGNORE INTO asset_folders (asset_id, folder_id) VALUES (?, ?)', [
          keep.id,
          rem.folder_id,
        ]);
        runStmt(
          'UPDATE assets SET rating = MAX(rating, ?), is_favorite = MAX(is_favorite, ?) WHERE id = ?',
          [rem.rating || 0, rem.is_favorite || 0, keep.id]
        );
        runStmt('UPDATE assets SET is_deleted = 1 WHERE id = ?', [rem.id]);
        removedCount++;
      }
    }
  });
  saveDatabaseImmediate();
  return { mergedGroups: groups.length, removedCount };
}

export function resetFalseBrokenAssets(): number {
  const count =
    queryOne<{ c: number }>('SELECT COUNT(*) as c FROM assets WHERE is_broken = 1 AND duration > 0')?.c || 0;
  if (count > 0) {
    runStmt('UPDATE assets SET is_broken = 0 WHERE is_broken = 1 AND duration > 0');
    saveDatabaseImmediate();
  }
  return count;
}

/**
 * Reclassify existing audio assets between 'music' and 'sfx' using filename, tags, folder context, and sfxMaxDuration.
 */
export function reclassifyAudioTypes(sfxMaxDuration = 20): { movedToMusic: number; movedToSfx: number } {
  const rows = queryAll<{
    id: number;
    name: string;
    media_type: MediaType;
    duration: number;
    folder_name: string;
  }>(`
    SELECT a.id, a.name, a.media_type, a.duration, COALESCE(f.display_name, '') AS folder_name
    FROM assets a
    LEFT JOIN folders f ON f.id = a.folder_id
    WHERE a.is_deleted = 0 AND a.media_type IN ('music', 'sfx')
  `);

  const tagLinks = queryAll<{ asset_id: number; tag_name: string }>(`
    SELECT at.asset_id, t.name AS tag_name
    FROM asset_tags at
    JOIN tags t ON t.id = at.tag_id
    WHERE t.group_name != 'Eagle库'
  `);
  const tagsByAsset = new Map<number, string[]>();
  for (const l of tagLinks) {
    let arr = tagsByAsset.get(l.asset_id);
    if (!arr) {
      arr = [];
      tagsByAsset.set(l.asset_id, arr);
    }
    arr.push(l.tag_name);
  }

  let movedToMusic = 0;
  let movedToSfx = 0;

  runInTransaction(() => {
    for (const row of rows) {
      const folderCtx = row.folder_name.replace(/^Eagle\s*·\s*.*/g, '').trim();
      const tagCtx = (tagsByAsset.get(row.id) || []).join(' ');
      const combined = `${row.name} ${folderCtx} ${tagCtx}`;

      let target: MediaType;
      const isExplicitMusic =
        /背景音乐|bgm|伴奏|原声|配乐|纯音乐|轻音乐|钢琴曲|吉他曲|dj|电音|舞曲|ost|航拍|延时|旅拍|vlog/i.test(
          combined
        ) && !/音效/i.test(row.name);

      if (isExplicitMusic) {
        target = 'music';
      } else if (
        /音效|配音|铃声|脚步声|笑声|猫叫|狗叫|拟声|asmr|转场|sfx|爱给网|人声|鼓掌|掌声|尖叫|警笛/i.test(combined)
      ) {
        target = 'sfx';
      } else if (row.duration > 0 && row.duration <= sfxMaxDuration) {
        target = 'sfx';
      } else {
        target = 'music';
      }

      if (target !== row.media_type) {
        runStmt('UPDATE assets SET media_type = ? WHERE id = ?', [target, row.id]);
        if (target === 'music') movedToMusic++;
        else movedToSfx++;
      }
    }
  });

  if (movedToMusic > 0 || movedToSfx > 0) {
    saveDatabaseImmediate();
  }
  return { movedToMusic, movedToSfx };
}

export function exportAllMetadata(): Array<{
  path: string;
  name: string;
  media_type: MediaType;
  rating: number;
  is_favorite: number;
  notes: string;
  markers: unknown[];
  tags: string[];
}> {
  const assets = queryAssets({});
  return assets.map((a) => ({
    path: a.path,
    name: a.name,
    media_type: a.media_type,
    rating: a.rating,
    is_favorite: a.is_favorite,
    notes: a.notes,
    markers: (() => {
      try {
        return a.markers_json ? JSON.parse(a.markers_json) : [];
      } catch {
        return [];
      }
    })(),
    tags: a.tags.map((t) => t.name),
  }));
}

export function getDbFilePath(): string {
  return dbFilePath;
}

export function listExtensions(): string[] {
  const rows = queryAll<{ ext: string }>(
    'SELECT DISTINCT LOWER(ext) AS ext FROM assets WHERE is_deleted = 0 ORDER BY ext ASC'
  );
  return rows.map((r) => r.ext);
}

export function getStats(): AppStats {
  const row = queryOne<{
    totalAssets: number;
    favorites: number;
    trash: number;
    recent: number;
    broken: number;
    music: number;
    sfx: number;
    video: number;
    image: number;
    pdf: number;
  }>(`
    SELECT
      SUM(CASE WHEN is_deleted = 0 THEN 1 ELSE 0 END) AS totalAssets,
      SUM(CASE WHEN is_deleted = 0 AND is_favorite = 1 THEN 1 ELSE 0 END) AS favorites,
      SUM(CASE WHEN is_deleted = 1 THEN 1 ELSE 0 END) AS trash,
      SUM(CASE WHEN is_deleted = 0 AND last_viewed_at > 0 THEN 1 ELSE 0 END) AS recent,
      SUM(CASE WHEN is_deleted = 0 AND is_broken = 1 THEN 1 ELSE 0 END) AS broken,
      SUM(CASE WHEN is_deleted = 0 AND media_type = 'music' THEN 1 ELSE 0 END) AS music,
      SUM(CASE WHEN is_deleted = 0 AND media_type = 'sfx' THEN 1 ELSE 0 END) AS sfx,
      SUM(CASE WHEN is_deleted = 0 AND media_type = 'video' THEN 1 ELSE 0 END) AS video,
      SUM(CASE WHEN is_deleted = 0 AND media_type = 'image' THEN 1 ELSE 0 END) AS image,
      SUM(CASE WHEN is_deleted = 0 AND media_type = 'pdf' THEN 1 ELSE 0 END) AS pdf
    FROM assets
  `);

  const untagged =
    queryOne<{ c: number }>(
      'SELECT COUNT(*) as c FROM assets a WHERE a.is_deleted = 0 AND NOT EXISTS (SELECT 1 FROM asset_tags at WHERE at.asset_id = a.id)'
    )?.c || 0;
  const fRow = queryOne<{ totalFolders: number; scannedFolders: number }>(`
    SELECT
      COUNT(*) AS totalFolders,
      SUM(CASE WHEN scanned = 1 THEN 1 ELSE 0 END) AS scannedFolders
    FROM folders WHERE is_virtual = 0
  `);

  return {
    totalAssets: row?.totalAssets || 0,
    favorites: row?.favorites || 0,
    untagged,
    trash: row?.trash || 0,
    recent: row?.recent || 0,
    broken: row?.broken || 0,
    music: row?.music || 0,
    sfx: row?.sfx || 0,
    video: row?.video || 0,
    image: row?.image || 0,
    pdf: row?.pdf || 0,
    scannedFolders: fRow?.scannedFolders || 0,
    totalFolders: fRow?.totalFolders || 0,
  };
}

export type { AssetMarker };
