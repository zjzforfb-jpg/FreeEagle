/// <reference types="vite/client" />
import type {
  AppSettings,
  AppStats,
  Asset,
  AssetQuery,
  BrokenAssetInfo,
  DuplicateGroup,
  Folder,
  Library,
  MediaType,
  ScanProgress,
  SmartFolder,
  SmartFolderRules,
  StorageInfo,
  Tag,
} from './types';

export interface EagleAPI {
  listLibraries: () => Promise<Library[]>;
  addLibraryDialog: (defaultMediaType?: MediaType) => Promise<{ library: Library; folders: Folder[] } | null>;
  addLibraryPath: (
    dirPath: string,
    defaultMediaType?: MediaType
  ) => Promise<{ library: Library; folders: Folder[] }>;
  setLibraryAutoWatch: (libraryId: number, autoWatch: boolean) => Promise<void>;
  removeLibrary: (libraryId: number) => Promise<void>;

  listFolders: (libraryId?: number | null) => Promise<Folder[]>;
  createVirtualFolder: (libraryId: number, name: string, parentId?: number | null, color?: string) => Promise<Folder>;
  updateFolder: (
    folderId: number,
    patch: { display_name?: string; color?: string; auto_tags_json?: string; parent_id?: number | null }
  ) => Promise<void>;
  deleteVirtualFolder: (folderId: number) => Promise<void>;
  scanFolder: (folderId: number) => Promise<{ imported: number }>;
  clearFolder: (folderId: number) => Promise<void>;
  refreshLibraryFolders: (libraryId: number) => Promise<Folder[]>;

  listSmartFolders: () => Promise<SmartFolder[]>;
  createSmartFolder: (name: string, color: string, rules: SmartFolderRules) => Promise<SmartFolder>;
  updateSmartFolder: (id: number, name: string, color: string, rules: SmartFolderRules) => Promise<void>;
  deleteSmartFolder: (id: number) => Promise<void>;

  queryAssets: (query: AssetQuery) => Promise<Asset[]>;
  listExtensions: () => Promise<string[]>;
  updateAsset: (assetId: number, patch: Record<string, unknown>) => Promise<void>;
  batchUpdateAssets: (
    assetIds: number[],
    patch: { rating?: number; is_favorite?: number; is_deleted?: number }
  ) => Promise<void>;
  batchAddTag: (assetIds: number[], tagName: string, groupName?: string) => Promise<Tag>;
  batchAddToFolder: (assetIds: number[], folderId: number) => Promise<void>;
  emptyTrash: () => Promise<void>;
  findDuplicates: () => Promise<DuplicateGroup[]>;
  mergeDuplicates: (keepAssetId: number, removeAssetIds: number[]) => Promise<void>;
  mergeAllDuplicates: () => Promise<{ mergedGroups: number; removedCount: number }>;
  scanBrokenAssets: () => Promise<BrokenAssetInfo[]>;
  trashBrokenAssets: (ids?: number[]) => Promise<number>;
  importEagleLibraryDialog: () => Promise<{ imported: number; libraries: string[] } | null>;
  importEagleLibraryPath: (rootPath: string) => Promise<{ imported: number; libraries: string[] }>;
  getAiConfig: () => Promise<{
    config: Record<string, unknown>;
    taxonomy: Record<string, Record<string, string[]>>;
    defaultTaxonomy?: Record<string, Record<string, string[]>>;
  }>;
  saveAiConfig: (config: Record<string, unknown>) => Promise<void>;
  testAiConnection: (config?: Record<string, unknown>) => Promise<{ ok: boolean; latencyMs: number; message: string }>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  reclassifyAudioTypes: (sfxMaxDuration?: number) => Promise<{ movedToMusic: number; movedToSfx: number }>;
  getStorageInfo: () => Promise<StorageInfo>;
  openUserDataDir: () => Promise<void>;
  backupDatabase: () => Promise<{ saved: boolean; path?: string }>;
  clearThumbnailCache: () => Promise<number>;
  exportMetadata: () => Promise<{ saved: boolean; path?: string; count?: number }>;
  runAcousticTagging: (assetIds: number[]) => Promise<{ processed: number; tagged: number }>;
  runLlmTagging: (
    options: { mediaType?: MediaType | 'all'; onlyUntagged?: boolean; limit?: number; assetIds?: number[] },
    overrideConfig?: Record<string, unknown>
  ) => Promise<{ processed: number; tagged: number }>;
  importDroppedPaths: (paths: string[], targetFolderId?: number | null) => Promise<{ imported: number }>;
  pasteClipboardImage: (targetFolderId?: number | null) => Promise<{ imported: boolean; assetId?: number }>;

  listTags: (mediaType?: MediaType | 'all') => Promise<Tag[]>;
  addTagToAsset: (assetId: number, tagName: string, groupName?: string) => Promise<Tag>;
  removeTagFromAsset: (assetId: number, tagId: number) => Promise<void>;
  updateTag: (
    tagId: number,
    patch: { name?: string; color?: string; group_name?: string; is_starred?: number }
  ) => Promise<void>;
  mergeTags: (sourceTagId: number, targetTagId: number) => Promise<void>;
  cleanupEmptyTags: () => Promise<number>;
  deleteTag: (tagId: number) => Promise<void>;

  getStats: () => Promise<AppStats>;
  showInFinder: (filePath: string) => Promise<void>;
  openExternalPath: (filePath: string) => Promise<void>;
  copyFileToClipboard: (filePath: string) => Promise<boolean>;
  copyText: (text: string) => Promise<void>;
  startDrag: (fileOrFiles: string | string[]) => void;
  mediaUrl: (filePath: string) => string;

  onScanProgress: (cb: (progress: ScanProgress) => void) => () => void;
  onLibraryChanged: (cb: () => void) => () => void;
  onAiProgress: (
    cb: (progress: {
      mode: 'acoustic' | 'llm';
      current: number;
      total: number;
      taggedCount: number;
      message: string;
      done: boolean;
    }) => void
  ) => () => void;
}

declare global {
  interface Window {
    eagle: EagleAPI;
  }
}
