import { contextBridge, ipcRenderer } from 'electron';
import type {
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
import type { AppSettings } from './settings';

const eagleApi = {
  // Libraries
  listLibraries: (): Promise<Library[]> => ipcRenderer.invoke('libraries:list'),
  addLibraryDialog: (defaultMediaType?: MediaType): Promise<{ library: Library; folders: Folder[] } | null> =>
    ipcRenderer.invoke('libraries:add-dialog', defaultMediaType),
  addLibraryPath: (
    dirPath: string,
    defaultMediaType?: MediaType
  ): Promise<{ library: Library; folders: Folder[] }> =>
    ipcRenderer.invoke('libraries:add-path', dirPath, defaultMediaType),
  setLibraryAutoWatch: (libraryId: number, autoWatch: boolean): Promise<void> =>
    ipcRenderer.invoke('libraries:set-auto-watch', libraryId, autoWatch),
  removeLibrary: (libraryId: number): Promise<void> => ipcRenderer.invoke('libraries:remove', libraryId),

  // Folders
  listFolders: (libraryId?: number | null): Promise<Folder[]> => ipcRenderer.invoke('folders:list', libraryId),
  createVirtualFolder: (libraryId: number, name: string, parentId?: number | null, color?: string): Promise<Folder> =>
    ipcRenderer.invoke('folders:create-virtual', libraryId, name, parentId, color),
  updateFolder: (
    folderId: number,
    patch: { display_name?: string; color?: string; auto_tags_json?: string; parent_id?: number | null }
  ): Promise<void> => ipcRenderer.invoke('folders:update', folderId, patch),
  deleteVirtualFolder: (folderId: number): Promise<void> => ipcRenderer.invoke('folders:delete-virtual', folderId),
  scanFolder: (folderId: number): Promise<{ imported: number }> => ipcRenderer.invoke('folders:scan', folderId),
  clearFolder: (folderId: number): Promise<void> => ipcRenderer.invoke('folders:clear', folderId),
  refreshLibraryFolders: (libraryId: number): Promise<Folder[]> =>
    ipcRenderer.invoke('folders:refresh-library', libraryId),

  // Smart Folders
  listSmartFolders: (): Promise<SmartFolder[]> => ipcRenderer.invoke('smart-folders:list'),
  createSmartFolder: (name: string, color: string, rules: SmartFolderRules): Promise<SmartFolder> =>
    ipcRenderer.invoke('smart-folders:create', name, color, rules),
  updateSmartFolder: (id: number, name: string, color: string, rules: SmartFolderRules): Promise<void> =>
    ipcRenderer.invoke('smart-folders:update', id, name, color, rules),
  deleteSmartFolder: (id: number): Promise<void> => ipcRenderer.invoke('smart-folders:delete', id),

  // Assets
  queryAssets: (query: AssetQuery): Promise<Asset[]> => ipcRenderer.invoke('assets:query', query),
  listExtensions: (): Promise<string[]> => ipcRenderer.invoke('assets:extensions'),
  updateAsset: (assetId: number, patch: Record<string, unknown>): Promise<void> =>
    ipcRenderer.invoke('assets:update', assetId, patch),
  batchUpdateAssets: (
    assetIds: number[],
    patch: { rating?: number; is_favorite?: number; is_deleted?: number }
  ): Promise<void> => ipcRenderer.invoke('assets:batch-update', assetIds, patch),
  batchAddTag: (assetIds: number[], tagName: string, groupName?: string): Promise<Tag> =>
    ipcRenderer.invoke('assets:batch-tag', assetIds, tagName, groupName),
  batchAddToFolder: (assetIds: number[], folderId: number): Promise<void> =>
    ipcRenderer.invoke('assets:batch-folder', assetIds, folderId),
  emptyTrash: (): Promise<void> => ipcRenderer.invoke('assets:empty-trash'),
  findDuplicates: (): Promise<DuplicateGroup[]> => ipcRenderer.invoke('assets:duplicates'),
  mergeDuplicates: (keepAssetId: number, removeAssetIds: number[]): Promise<void> =>
    ipcRenderer.invoke('assets:merge-duplicates', keepAssetId, removeAssetIds),
  mergeAllDuplicates: (): Promise<{ mergedGroups: number; removedCount: number }> =>
    ipcRenderer.invoke('assets:merge-all-duplicates'),
  scanBrokenAssets: (): Promise<BrokenAssetInfo[]> => ipcRenderer.invoke('assets:scan-broken'),
  trashBrokenAssets: (ids?: number[]): Promise<number> => ipcRenderer.invoke('assets:trash-broken', ids),
  importEagleLibraryDialog: (): Promise<{ imported: number; libraries: string[] } | null> =>
    ipcRenderer.invoke('eagle:import-dialog'),
  importEagleLibraryPath: (rootPath: string): Promise<{ imported: number; libraries: string[] }> =>
    ipcRenderer.invoke('eagle:import-path', rootPath),
  getAiConfig: () => ipcRenderer.invoke('ai:get-config'),
  saveAiConfig: (config: Record<string, unknown>): Promise<void> => ipcRenderer.invoke('ai:save-config', config),
  testAiConnection: (config?: Record<string, unknown>): Promise<{ ok: boolean; latencyMs: number; message: string }> =>
    ipcRenderer.invoke('ai:test-connection', config),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('settings:save', patch),
  reclassifyAudioTypes: (sfxMaxDuration?: number): Promise<{ movedToMusic: number; movedToSfx: number }> =>
    ipcRenderer.invoke('assets:reclassify-audio', sfxMaxDuration),
  getStorageInfo: (): Promise<StorageInfo> => ipcRenderer.invoke('storage:info'),
  openUserDataDir: (): Promise<void> => ipcRenderer.invoke('storage:open-userdata'),
  backupDatabase: (): Promise<{ saved: boolean; path?: string }> => ipcRenderer.invoke('storage:backup-db'),
  clearThumbnailCache: (): Promise<number> => ipcRenderer.invoke('storage:clear-thumbs'),
  exportMetadata: (): Promise<{ saved: boolean; path?: string; count?: number }> =>
    ipcRenderer.invoke('storage:export-metadata'),
  runAcousticTagging: (assetIds: number[]): Promise<{ processed: number; tagged: number }> =>
    ipcRenderer.invoke('ai:run-acoustic', assetIds),
  runLlmTagging: (
    options: { mediaType?: MediaType | 'all'; onlyUntagged?: boolean; limit?: number; assetIds?: number[] },
    overrideConfig?: Record<string, unknown>
  ): Promise<{ processed: number; tagged: number }> => ipcRenderer.invoke('ai:run-llm', options, overrideConfig),
  importDroppedPaths: (paths: string[], targetFolderId?: number | null): Promise<{ imported: number }> =>
    ipcRenderer.invoke('assets:import-dropped', paths, targetFolderId),
  pasteClipboardImage: (targetFolderId?: number | null): Promise<{ imported: boolean; assetId?: number }> =>
    ipcRenderer.invoke('assets:paste-clipboard', targetFolderId),

  // Tags
  listTags: (mediaType?: MediaType | 'all'): Promise<Tag[]> => ipcRenderer.invoke('tags:list', mediaType),
  addTagToAsset: (assetId: number, tagName: string, groupName?: string): Promise<Tag> =>
    ipcRenderer.invoke('tags:add-to-asset', assetId, tagName, groupName),
  removeTagFromAsset: (assetId: number, tagId: number): Promise<void> =>
    ipcRenderer.invoke('tags:remove-from-asset', assetId, tagId),
  updateTag: (
    tagId: number,
    patch: { name?: string; color?: string; group_name?: string; is_starred?: number }
  ): Promise<void> => ipcRenderer.invoke('tags:update', tagId, patch),
  mergeTags: (sourceTagId: number, targetTagId: number): Promise<void> =>
    ipcRenderer.invoke('tags:merge', sourceTagId, targetTagId),
  cleanupEmptyTags: (): Promise<number> => ipcRenderer.invoke('tags:cleanup-empty'),
  deleteTag: (tagId: number): Promise<void> => ipcRenderer.invoke('tags:delete', tagId),

  // Stats & OS integration
  getStats: (): Promise<AppStats> => ipcRenderer.invoke('stats:get'),
  showInFinder: (filePath: string): Promise<void> => ipcRenderer.invoke('os:show-in-finder', filePath),
  openExternalPath: (filePath: string): Promise<void> => ipcRenderer.invoke('os:open-path', filePath),
  copyFileToClipboard: (filePath: string): Promise<boolean> => ipcRenderer.invoke('os:copy-file', filePath),
  copyText: (text: string): Promise<void> => ipcRenderer.invoke('os:copy-text', text),
  startDrag: (fileOrFiles: string | string[]): void => ipcRenderer.send('os:start-drag', fileOrFiles),
  mediaUrl: (filePath: string): string => `media://local?path=${encodeURIComponent(filePath)}`,

  // Events
  onScanProgress: (cb: (progress: ScanProgress) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, data: ScanProgress) => cb(data);
    ipcRenderer.on('scan:progress', listener);
    return () => ipcRenderer.removeListener('scan:progress', listener);
  },
  onLibraryChanged: (cb: () => void): (() => void) => {
    const listener = () => cb();
    ipcRenderer.on('library:changed', listener);
    return () => ipcRenderer.removeListener('library:changed', listener);
  },
  onAiProgress: (
    cb: (progress: {
      mode: 'acoustic' | 'llm';
      current: number;
      total: number;
      taggedCount: number;
      message: string;
      done: boolean;
    }) => void
  ): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, data: Parameters<typeof cb>[0]) => cb(data);
    ipcRenderer.on('ai:progress', listener);
    return () => ipcRenderer.removeListener('ai:progress', listener);
  },
};

contextBridge.exposeInMainWorld('eagle', eagleApi);
export type EagleAPI = typeof eagleApi;
