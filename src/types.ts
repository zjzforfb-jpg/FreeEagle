export type MediaType = 'music' | 'sfx' | 'video' | 'image' | 'pdf';
export type ThemeId = 'dark-gray' | 'pure-black' | 'blue-gray' | 'warm-dark' | 'light';

export interface Library {
  id: number;
  name: string;
  path: string;
  default_media_type: MediaType;
  auto_watch: number;
  is_online?: boolean;
  folder_count?: number;
  asset_count?: number;
  created_at: number;
}

export interface Folder {
  id: number;
  library_id: number;
  parent_id: number | null;
  name: string;
  display_name: string;
  path: string;
  color: string;
  auto_tags_json: string;
  is_virtual: number;
  sort_order: number;
  scanned: number;
  file_count_preview: number;
  asset_count?: number;
  is_online?: boolean;
  created_at: number;
}

export interface SmartFolderRules {
  mediaType?: MediaType | 'all';
  minRating?: number;
  favoritesOnly?: boolean;
  tagIds?: number[];
  tagMode?: 'AND' | 'OR';
  excludeTagIds?: number[];
  durationRange?: 'all' | 'short' | 'medium' | 'long';
  ext?: string;
  search?: string;
  colorHex?: string;
  aspectRatio?: 'all' | 'landscape' | 'portrait' | 'square';
}

export interface SmartFolder {
  id: number;
  name: string;
  color: string;
  rules: SmartFolderRules;
  created_at: number;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
  group_name: string;
  is_starred: number;
  asset_count?: number;
}

export interface AssetMarker {
  id: string;
  time: number;
  label: string;
  color?: string;
}

export interface Asset {
  id: number;
  library_id: number;
  folder_id: number;
  folder_name?: string;
  folder_ids?: number[];
  path: string;
  name: string;
  ext: string;
  media_type: MediaType;
  size: number;
  hash: string;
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
  bpm: number;
  waveform_json: string | null;
  colors_json: string | null;
  thumbnail_path: string | null;
  sprite_path: string | null;
  markers_json: string | null;
  lyrics_json?: string | null;
  rating: number;
  is_favorite: number;
  is_deleted: number;
  is_broken: number;
  notes: string;
  last_viewed_at: number;
  mtime: number;
  created_at: number;
  tags: Tag[];
}

export interface AudioOutputDevice {
  id: string;
  label: string;
}

export interface MpvAudioState {
  active: boolean;
  assetId: number | null;
  paused: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  engine: 'mpv';
  exclusive: boolean;
  deviceLabel: string;
  sourceParams?: {
    samplerate?: number;
    format?: string;
    channels?: string;
  };
  outputParams?: {
    samplerate?: number;
    format?: string;
    channels?: string;
  };
  ended?: boolean;
  error?: string;
}

export interface AssetQuery {
  libraryId?: number | null;
  folderId?: number | null;
  mediaType?: MediaType | 'all';
  tagIds?: number[];
  tagMode?: 'AND' | 'OR';
  excludeTagIds?: number[];
  search?: string;
  favoritesOnly?: boolean;
  untaggedOnly?: boolean;
  recentOnly?: boolean;
  randomOrder?: boolean;
  trashOnly?: boolean;
  hideBroken?: boolean;
  minRating?: number;
  durationRange?: 'all' | 'short' | 'medium' | 'long';
  qualityFilter?: 'all' | 'hires' | 'lossless' | '4k' | 'hdr';
  ext?: string;
  colorHex?: string;
  aspectRatio?: 'all' | 'landscape' | 'portrait' | 'square';
  sortBy?: 'name' | 'duration' | 'rating' | 'size' | 'created_at' | 'last_viewed_at';
  sortOrder?: 'asc' | 'desc';
}

export interface ScanProgress {
  folderId: number;
  folderName: string;
  current: number;
  total: number;
  done: boolean;
}

export interface DuplicateGroup {
  key: string;
  reason: 'hash' | 'name_duration';
  assets: Asset[];
}

export interface BrokenAssetInfo {
  id: number;
  name: string;
  path: string;
  folder_name: string;
  size: number;
  reason: string;
}

export interface AppStats {
  totalAssets: number;
  favorites: number;
  untagged: number;
  trash: number;
  recent: number;
  broken: number;
  music: number;
  sfx: number;
  video: number;
  image: number;
  pdf: number;
  scannedFolders: number;
  totalFolders: number;
}

export interface AppSettings {
  defaultViewMode: 'list' | 'grid';
  defaultCardSize: number;
  defaultFoldersExpanded: boolean;
  chorusMode: 'auto' | '20' | '30' | '40';
  seekStepSeconds: number;
  onTrackEnded: 'next' | 'loop' | 'stop';
  autoPlayOnStep: boolean;
  videoAutoPlay: boolean;
  videoMutedDefault: boolean;
  sfxMaxDuration: number;
  audioEngine: 'auto' | 'mpv' | 'html5';
  webAudioDeviceId: string;
  mpvAudioDevice: string;
  audioExclusive: boolean;
  audioHighQualityResample: boolean;
  audioChannelMode: 'stereo' | 'left' | 'right' | 'mono';
  videoEngine: 'auto' | 'mpv' | 'html5';
  videoQualityPreset: 'high' | 'balanced' | 'fast';
  videoHdrToneMapping: boolean;
  closeToTray: boolean;
  minimizeToTray: boolean;
  menuBarLyrics: boolean;
  menuBarLyricsBilingual: boolean;
  menuBarLyricsMaxChars: number;
  customTaxonomy?: Record<string, Record<string, string[]>>;
  audioReclassifiedV1?: boolean;
}

export interface StorageInfo {
  userDataPath: string;
  dbPath: string;
  dbSizeBytes: number;
  thumbCacheBytes: number;
  ffmpegPath: string | null;
  ffprobePath: string | null;
  mpvPath: string | null;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  text: string;
  translation?: string;
}

export interface LyricCandidate {
  id: string;
  source: 'embedded' | 'local' | 'lrclib' | 'netease';
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  synced: boolean;
  instrumental?: boolean;
  hasTranslation?: boolean;
  lrc: string;
  tlyric?: string;
  score: number;
}

export interface AssetLyricsData {
  assetId: number;
  source: string;
  title?: string;
  artist?: string;
  album?: string;
  coverPath?: string | null;
  synced: boolean;
  instrumental: boolean;
  offsetMs: number;
  lrc: string;
  tlyric?: string;
  lines: LyricLine[];
}

export interface SubtitleTrackInfo {
  id: string;
  kind: 'external' | 'embedded';
  label: string;
  lang?: string;
  codec?: string;
  path?: string;
  streamIndex?: number;
  bitmapOnly?: boolean;
}

