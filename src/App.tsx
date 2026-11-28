import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sidebar, type NavSection } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { FilterBar } from './components/FilterBar';
import { AssetList } from './components/AssetList';
import { Inspector } from './components/Inspector';
import { WaveformPlayer } from './components/WaveformPlayer';
import { ImmersivePlayer } from './components/ImmersivePlayer';
import { LightboxModal } from './components/LightboxModal';
import { AiTagModal } from './components/AiTagModal';
import { SettingsModal } from './components/SettingsModal';
import {
  DuplicateModal,
  QuickJumpModal,
  QuickTagModal,
  SmartFolderModal,
  TagManagerModal,
} from './components/Modals';
import type {
  AppSettings,
  AppStats,
  Asset,
  AssetMarker,
  AssetQuery,
  AudioOutputDevice,
  Folder,
  Library,
  MediaType,
  MpvAudioState,
  ScanProgress,
  SmartFolder,
  SmartFolderRules,
  Tag,
  ThemeId,
} from './types';
import { applyMediaSinkId, isCinemaVideo, isHiResAudio, isLosslessAudio } from './utils/format';

const EMPTY_STATS: AppStats = {
  totalAssets: 0,
  favorites: 0,
  untagged: 0,
  trash: 0,
  recent: 0,
  broken: 0,
  music: 0,
  sfx: 0,
  video: 0,
  image: 0,
  pdf: 0,
  scannedFolders: 0,
  totalFolders: 0,
};

const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultViewMode: 'list',
  defaultCardSize: 220,
  defaultFoldersExpanded: false,
  chorusMode: 'auto',
  seekStepSeconds: 10,
  onTrackEnded: 'next',
  autoPlayOnStep: true,
  videoAutoPlay: true,
  videoMutedDefault: false,
  sfxMaxDuration: 20,
  audioEngine: 'auto',
  webAudioDeviceId: '',
  mpvAudioDevice: 'auto',
  audioExclusive: false,
  audioHighQualityResample: true,
  audioChannelMode: 'stereo',
  videoEngine: 'auto',
  videoQualityPreset: 'high',
  videoHdrToneMapping: true,
  closeToTray: true,
  minimizeToTray: true,
  menuBarLyrics: true,
  menuBarLyricsBilingual: false,
  menuBarLyricsMaxChars: 24,
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [theme, setTheme] = useState<ThemeId>(() => (localStorage.getItem('fe-theme') as ThemeId) || 'dark-gray');
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [smartFolders, setSmartFolders] = useState<SmartFolder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [extensions, setExtensions] = useState<string[]>([]);
  const [stats, setStats] = useState<AppStats>(EMPTY_STATS);
  const [assets, setAssets] = useState<Asset[]>([]);

  // Navigation & Advanced Filters
  const [activeNav, setActiveNav] = useState<NavSection>({ type: 'all' });
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [excludeTagIds, setExcludeTagIds] = useState<number[]>([]);
  const [tagMode, setTagMode] = useState<'AND' | 'OR'>('AND');
  const [extFilter, setExtFilter] = useState('all');
  const [colorHex, setColorHex] = useState('');
  const [aspectRatio, setAspectRatio] = useState<NonNullable<AssetQuery['aspectRatio']>>('all');
  const [qualityFilter, setQualityFilter] = useState<NonNullable<AssetQuery['qualityFilter']>>('all');
  const [durationRange, setDurationRange] = useState<NonNullable<AssetQuery['durationRange']>>('all');
  const [minRating, setMinRating] = useState(0);
  const [sortBy, setSortBy] = useState<NonNullable<AssetQuery['sortBy']>>('name');
  const [sortOrder, setSortOrder] = useState<NonNullable<AssetQuery['sortOrder']>>('asc');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [cardSize, setCardSize] = useState(220);

  // Multi-selection & Playback
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<number | null>(null);
  const [playingAssetId, setPlayingAssetId] = useState<number | null>(null);
  const [playingAssetObj, setPlayingAssetObj] = useState<Asset | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeAudioBackend, setActiveAudioBackend] = useState<'html5' | 'mpv'>('html5');
  const [mpvStatus, setMpvStatus] = useState<{ available: boolean; path: string | null }>({ available: false, path: null });
  const [mpvAudioDevices, setMpvAudioDevices] = useState<AudioOutputDevice[]>([]);
  const [webAudioDevices, setWebAudioDevices] = useState<AudioOutputDevice[]>([]);
  const [mpvState, setMpvState] = useState<MpvAudioState | null>(null);
  const [audioVolume, setAudioVolume] = useState(85);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioLoop, setAudioLoop] = useState(false);
  const [audioSpeed, setAudioSpeed] = useState(1);
  const [chorusPreview, setChorusPreview] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  const [showInspector, setShowInspector] = useState(true);

  // Modals & Context Menu & Toast
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [quickTagOpen, setQuickTagOpen] = useState(false);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [smartFolderModal, setSmartFolderModal] = useState<{ open: boolean; editing: SmartFolder | null }>({
    open: false,
    editing: null,
  });
  const [lightboxAssetId, setLightboxAssetId] = useState<number | null>(null);
  const [immersiveOpen, setImmersiveOpen] = useState(false);
  const [revealAssetTick, setRevealAssetTick] = useState(0);
  const [contextMenu, setContextMenu] = useState<{ asset: Asset; x: number; y: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const hasTopModalOpen =
    settingsOpen ||
    quickJumpOpen ||
    quickTagOpen ||
    tagManagerOpen ||
    duplicatesOpen ||
    aiModalOpen ||
    smartFolderModal.open ||
    lightboxAssetId !== null;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const probedIdsRef = useRef<Set<number>>(new Set());
  const mpvEndedGuardRef = useRef<number | null>(null);
  const lastTrayTimeSentRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('fe-theme', theme);
  }, [theme]);

  const refreshAudioDevices = useCallback(async () => {
    try {
      const [status, mpvDevs] = await Promise.all([
        window.eagle.getMpvStatus(),
        window.eagle.listMpvAudioDevices(),
      ]);
      setMpvStatus(status);
      setMpvAudioDevices(mpvDevs);
    } catch {
      // ignore
    }
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices();
        const outs = list
          .filter((d) => d.kind === 'audiooutput')
          .map((d, idx) => ({
            id: d.deviceId,
            label: d.label || `音频输出端口 ${idx + 1}`,
          }));
        setWebAudioDevices(outs);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    window.eagle.getSettings().then((s) => {
      if (s) {
        setSettings({ ...DEFAULT_APP_SETTINGS, ...s });
        setViewMode(s.defaultViewMode);
        setCardSize(s.defaultCardSize);
      }
    });
    refreshAudioDevices();
  }, [refreshAudioDevices]);

  useEffect(() => {
    if (audioRef.current && settings.webAudioDeviceId) {
      applyMediaSinkId(audioRef.current, settings.webAudioDeviceId);
    }
  }, [settings.webAudioDeviceId]);

  const handleUpdateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = await window.eagle.saveSettings(patch);
      setSettings(next);
      if (
        patch.mpvAudioDevice !== undefined ||
        patch.audioExclusive !== undefined ||
        patch.audioHighQualityResample !== undefined
      ) {
        window.eagle.mpvAudioReconfigure(next.mpvAudioDevice, next.audioExclusive, next.audioHighQualityResample);
      }
      if (patch.audioChannelMode !== undefined) {
        window.eagle.mpvAudioSetChannelMode(patch.audioChannelMode);
      }
      if (patch.webAudioDeviceId !== undefined && audioRef.current) {
        applyMediaSinkId(audioRef.current, patch.webAudioDeviceId);
      }
    },
    []
  );

  const loadSidebarData = useCallback(async () => {
    const [libs, flds, sfs, tgs, exts, st] = await Promise.all([
      window.eagle.listLibraries(),
      window.eagle.listFolders(),
      window.eagle.listSmartFolders(),
      window.eagle.listTags(mediaTypeFilter),
      window.eagle.listExtensions(),
      window.eagle.getStats(),
    ]);
    setLibraries(libs);
    setFolders(flds);
    setSmartFolders(sfs);
    setTags(tgs);
    setExtensions(exts);
    setStats(st);
  }, [mediaTypeFilter]);

  const activeSmartFolder = useMemo(
    () => (activeNav.type === 'smart' ? smartFolders.find((s) => s.id === activeNav.smartFolderId) || null : null),
    [activeNav, smartFolders]
  );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 180);
    return () => clearTimeout(t);
  }, [search]);

  const loadAssets = useCallback(async () => {
    const query: AssetQuery = {
      mediaType: mediaTypeFilter,
      search: debouncedSearch,
      tagIds: selectedTagIds,
      excludeTagIds,
      tagMode,
      ext: extFilter,
      colorHex,
      aspectRatio,
      qualityFilter,
      durationRange,
      minRating,
      sortBy,
      sortOrder,
    };

    if (activeNav.type === 'favorites') query.favoritesOnly = true;
    if (activeNav.type === 'untagged') query.untaggedOnly = true;
    if (activeNav.type === 'recent') query.recentOnly = true;
    if (activeNav.type === 'random') query.randomOrder = true;
    if (activeNav.type === 'trash') query.trashOnly = true;
    if (activeNav.type === 'folder') query.folderId = activeNav.folderId;
    if (activeNav.type === 'tag') {
      query.tagIds = Array.from(new Set([...(query.tagIds || []), activeNav.tagId]));
    }
    if (activeNav.type === 'smart' && activeSmartFolder) {
      const r = activeSmartFolder.rules;
      if (r.mediaType && r.mediaType !== 'all') query.mediaType = r.mediaType;
      if (r.minRating) query.minRating = Math.max(query.minRating || 0, r.minRating);
      if (r.favoritesOnly) query.favoritesOnly = true;
      if (r.durationRange && r.durationRange !== 'all') query.durationRange = r.durationRange;
      if (r.tagIds && r.tagIds.length > 0) query.tagIds = Array.from(new Set([...(query.tagIds || []), ...r.tagIds]));
      if (r.search) query.search = [query.search, r.search].filter(Boolean).join(' ');
    }

    const rows = await window.eagle.queryAssets(query);
    setAssets(rows);
  }, [
    activeNav,
    activeSmartFolder,
    mediaTypeFilter,
    debouncedSearch,
    selectedTagIds,
    excludeTagIds,
    tagMode,
    extFilter,
    colorHex,
    aspectRatio,
    qualityFilter,
    durationRange,
    minRating,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    loadSidebarData();
  }, [loadSidebarData]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    const u1 = window.eagle.onScanProgress((prog) => {
      setScanProgress(prog);
      if (prog.done) {
        loadSidebarData();
        loadAssets();
      }
    });
    const u2 = window.eagle.onLibraryChanged(() => {
      loadSidebarData();
      loadAssets();
    });
    return () => {
      u1();
      u2();
    };
  }, [loadSidebarData, loadAssets]);

  const activeFolder = useMemo(
    () => (activeNav.type === 'folder' ? folders.find((f) => f.id === activeNav.folderId) || null : null),
    [activeNav, folders]
  );

  const primarySelectedAsset = useMemo(() => {
    if (lastSelectedId) {
      const found = assets.find((a) => a.id === lastSelectedId);
      if (found) return found;
    }
    const firstId = selectedIds.values().next().value;
    return firstId ? assets.find((a) => a.id === firstId) || null : null;
  }, [assets, selectedIds, lastSelectedId]);

  const playingAsset = useMemo(
    () => (playingAssetId ? assets.find((a) => a.id === playingAssetId) || playingAssetObj : primarySelectedAsset),
    [assets, playingAssetId, playingAssetObj, primarySelectedAsset]
  );

  const lightboxAsset = useMemo(
    () => (lightboxAssetId ? assets.find((a) => a.id === lightboxAssetId) || null : null),
    [assets, lightboxAssetId]
  );

  const markViewed = useCallback((assetId: number) => {
    window.eagle.updateAsset(assetId, { last_viewed_at: Date.now() });
  }, []);

  const reprobeAssetMeta = useCallback(async (assetId: number, notify = false) => {
    const meta = await window.eagle.probeAssetMeta(assetId);
    if (!meta) return;
    const patchMeta = (a: Asset): Asset =>
      a.id === assetId
        ? {
            ...a,
            duration: meta.duration > 0 ? meta.duration : a.duration,
            bitrate: meta.bitrate > 0 ? meta.bitrate : a.bitrate,
            sample_rate: meta.sample_rate > 0 ? meta.sample_rate : a.sample_rate,
            bit_depth: meta.bit_depth,
            channels: meta.channels,
            channel_layout: meta.channel_layout,
            audio_codec: meta.audio_codec,
            video_codec: meta.video_codec,
            width: meta.width > 0 ? meta.width : a.width,
            height: meta.height > 0 ? meta.height : a.height,
            fps: meta.fps,
            hdr_type: meta.hdr_type,
          }
        : a;
    setAssets((prev) => prev.map(patchMeta));
    setPlayingAssetObj((prev) => (prev ? patchMeta(prev) : prev));
    if (notify) showToast('已更新深度媒体规格参数');
  }, [showToast]);

  // Auto on-demand probe for selected/playing assets missing detailed codec/bit-depth metadata
  useEffect(() => {
    const target = playingAsset || primarySelectedAsset;
    if (!target) return;
    if (target.media_type === 'image' || target.media_type === 'pdf') return;
    const needsAudioProbe =
      (target.media_type === 'music' || target.media_type === 'sfx') && !target.audio_codec && !target.sample_rate;
    const needsVideoProbe = target.media_type === 'video' && !target.video_codec;
    if ((needsAudioProbe || needsVideoProbe) && !probedIdsRef.current.has(target.id)) {
      probedIdsRef.current.add(target.id);
      reprobeAssetMeta(target.id, false);
    }
  }, [playingAsset?.id, primarySelectedAsset?.id, reprobeAssetMeta]);

  const pauseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    window.eagle.mpvAudioStop().catch(() => {});
    setIsPlaying(false);
  }, []);

  const openMpvCinema = useCallback(
    async (asset: Asset) => {
      pauseAudio();
      setLightboxAssetId(null);
      markViewed(asset.id);
      try {
        await window.eagle.mpvVideoOpen(asset.path, asset.name, {
          qualityPreset: settings.videoQualityPreset,
          hdrToneMapping: settings.videoHdrToneMapping,
          audioDevice: settings.mpvAudioDevice,
          exclusive: settings.audioExclusive,
          muted: settings.videoMutedDefault,
          volume: audioVolume,
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '启动 mpv 影院窗口失败');
      }
    },
    [pauseAudio, markViewed, settings, audioVolume, showToast]
  );

  const openLightbox = useCallback(
    (asset: Asset) => {
      pauseAudio();
      markViewed(asset.id);
      if (
        asset.media_type === 'video' &&
        mpvStatus.available &&
        (settings.videoEngine === 'mpv' || (settings.videoEngine === 'auto' && isCinemaVideo(asset)))
      ) {
        openMpvCinema(asset);
        return;
      }
      window.eagle.mpvVideoClose().catch(() => {});
      setLightboxAssetId(asset.id);
    },
    [pauseAudio, markViewed, mpvStatus.available, settings.videoEngine, openMpvCinema]
  );

  const handleSelectAsset = useCallback(
    (asset: Asset, e: React.MouseEvent) => {
      setContextMenu(null);
      if (e.metaKey || e.ctrlKey) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(asset.id)) next.delete(asset.id);
          else next.add(asset.id);
          return next;
        });
        setLastSelectedId(asset.id);
      } else if (e.shiftKey && lastSelectedId !== null) {
        const idxA = assets.findIndex((a) => a.id === lastSelectedId);
        const idxB = assets.findIndex((a) => a.id === asset.id);
        if (idxA >= 0 && idxB >= 0) {
          const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          setSelectedIds(new Set(assets.slice(start, end + 1).map((a) => a.id)));
        }
      } else {
        setSelectedIds(new Set([asset.id]));
        setLastSelectedId(asset.id);
      }
    },
    [assets, lastSelectedId]
  );

  const computeStartTime = useCallback(
    (asset: Asset): number => {
      if (!chorusPreview || asset.duration <= 15) return 0;
      let ratio = settings.chorusMode === '20' ? 0.2 : settings.chorusMode === '30' ? 0.3 : settings.chorusMode === '40' ? 0.4 : 0.3;
      if (settings.chorusMode === 'auto' && asset.waveform_json) {
        try {
          const peaks: number[] = JSON.parse(asset.waveform_json);
          if (peaks.length >= 20) {
            const sIdx = Math.floor(peaks.length * 0.18);
            const eIdx = Math.floor(peaks.length * 0.8);
            let bestIdx = Math.floor(peaks.length * 0.3);
            let bestEnergy = -1;
            for (let i = sIdx; i < eIdx - 4; i++) {
              const energy = peaks[i] + peaks[i + 1] + peaks[i + 2] + peaks[i + 3];
              if (energy > bestEnergy) {
                bestEnergy = energy;
                bestIdx = i;
              }
            }
            ratio = bestIdx / peaks.length;
          }
        } catch {
          // fallback 0.3
        }
      }
      return asset.duration * ratio;
    },
    [chorusPreview, settings.chorusMode]
  );

  const shouldUseMpvAudio = useCallback(
    (asset: Asset): boolean => {
      if (!mpvStatus.available) return false;
      if (settings.audioEngine === 'html5') return false;
      if (settings.audioEngine === 'mpv') return true;
      return (
        settings.audioExclusive ||
        settings.mpvAudioDevice !== 'auto' ||
        settings.audioChannelMode !== 'stereo' ||
        audioVolume > 100 ||
        isHiResAudio(asset) ||
        isLosslessAudio(asset)
      );
    },
    [mpvStatus.available, settings.audioEngine, settings.audioExclusive, settings.mpvAudioDevice, settings.audioChannelMode, audioVolume]
  );

  const playAsset = useCallback(
    (asset: Asset) => {
      markViewed(asset.id);
      if (asset.media_type !== 'music' && asset.media_type !== 'sfx') {
        openLightbox(asset);
        return;
      }
      // Strict A/V mutual exclusion
      setLightboxAssetId(null);
      window.eagle.mpvVideoClose().catch(() => {});

      const useMpv = shouldUseMpvAudio(asset);

      if (playingAssetId === asset.id) {
        if (useMpv && activeAudioBackend === 'mpv') {
          const nextPaused = isPlaying;
          window.eagle.mpvAudioSetPaused(nextPaused).catch(() => {});
          setIsPlaying(!nextPaused);
          return;
        }
        const audio = audioRef.current;
        if (audio && activeAudioBackend === 'html5') {
          if (audio.paused) {
            audio.play().catch(() => {});
            setIsPlaying(true);
          } else {
            audio.pause();
            setIsPlaying(false);
          }
          return;
        }
      }

      setSelectedIds(new Set([asset.id]));
      setLastSelectedId(asset.id);
      setPlayingAssetId(asset.id);
      setPlayingAssetObj(asset);
      mpvEndedGuardRef.current = null;

      if (useMpv) {
        if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
        setActiveAudioBackend('mpv');
        setIsPlaying(true);
        const startTime = computeStartTime(asset);
        window.eagle
          .mpvAudioPlay(asset.id, asset.path, {
            startTime,
            volume: audioVolume,
            muted: audioMuted,
            loop: audioLoop || settings.onTrackEnded === 'loop',
            speed: audioSpeed,
            channelMode: settings.audioChannelMode,
            audioDevice: settings.mpvAudioDevice,
            exclusive: settings.audioExclusive,
            highQualityResample: settings.audioHighQualityResample,
          })
          .catch(() => {
            setIsPlaying(false);
            showToast(`mpv 播放「${asset.name}」失败，请检查文件或音频设备`);
          });
      } else {
        window.eagle.mpvAudioStop().catch(() => {});
        setActiveAudioBackend('html5');
        const audio = audioRef.current;
        if (!audio) return;
        audio.src = window.eagle.mediaUrl(asset.path);
        audio.play().then(
          () => setIsPlaying(true),
          () => setIsPlaying(false)
        );
      }
    },
    [
      playingAssetId,
      activeAudioBackend,
      isPlaying,
      markViewed,
      openLightbox,
      shouldUseMpvAudio,
      computeStartTime,
      audioVolume,
      audioMuted,
      audioLoop,
      audioSpeed,
      settings,
      showToast,
    ]
  );

  const handleTogglePlay = useCallback(() => {
    if (primarySelectedAsset && primarySelectedAsset.media_type !== 'music' && primarySelectedAsset.media_type !== 'sfx') {
      if (lightboxAssetId) {
        setLightboxAssetId(null);
      } else {
        openLightbox(primarySelectedAsset);
      }
      return;
    }
    if (!playingAsset && assets.length > 0) {
      playAsset(assets[0]);
      return;
    }
    if (activeAudioBackend === 'mpv' && playingAsset) {
      if (!mpvState?.active || mpvState.assetId !== playingAsset.id) {
        playAsset(playingAsset);
        return;
      }
      const nextPaused = isPlaying;
      window.eagle.mpvAudioSetPaused(nextPaused).catch(() => {});
      setIsPlaying(!nextPaused);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      setLightboxAssetId(null);
      window.eagle.mpvVideoClose().catch(() => {});
      audio.play().catch(() => {});
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [primarySelectedAsset, lightboxAssetId, openLightbox, playingAsset, assets, playAsset, activeAudioBackend, mpvState, isPlaying]);

  const stepTrack = useCallback(
    (delta: number, autoPlay = true) => {
      if (assets.length === 0) return;
      const curIdx = assets.findIndex((a) => a.id === (lightboxAssetId ?? playingAssetId ?? lastSelectedId));
      if (immersiveOpen && !lightboxAssetId) {
        const isVideoMode = playingAsset?.media_type === 'video';
        const matchAsset = (a: Asset) =>
          isVideoMode ? a.media_type === 'video' : a.media_type === 'music' || a.media_type === 'sfx';
        let next: Asset | null = null;
        for (let step = 1; step <= assets.length; step++) {
          const idx =
            curIdx < 0
              ? delta >= 0
                ? step - 1
                : assets.length - step
              : (curIdx + delta * step + assets.length * 2) % assets.length;
          const cand = assets[idx];
          if (cand && matchAsset(cand)) {
            next = cand;
            break;
          }
        }
        if (!next || next.id === playingAsset?.id) {
          showToast(isVideoMode ? '当前列表只有这一个视频' : '当前列表只有这一首歌曲');
          return;
        }
        if (isVideoMode) {
          setPlayingAssetId(next.id);
          setPlayingAssetObj(next);
          setSelectedIds(new Set([next.id]));
          setLastSelectedId(next.id);
          markViewed(next.id);
        } else {
          playAsset(next);
        }
        return;
      }
      const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + assets.length) % assets.length;
      const next = assets[nextIdx];
      if (lightboxAssetId) {
        setLightboxAssetId(next.id);
        setSelectedIds(new Set([next.id]));
        setLastSelectedId(next.id);
        markViewed(next.id);
      } else if (autoPlay) {
        playAsset(next);
      } else {
        setSelectedIds(new Set([next.id]));
        setLastSelectedId(next.id);
      }
    },
    [
      assets,
      lightboxAssetId,
      playingAssetId,
      lastSelectedId,
      immersiveOpen,
      playingAsset?.id,
      playingAsset?.media_type,
      playAsset,
      markViewed,
      showToast,
    ]
  );

  // Listen to mpv headless audio engine events
  useEffect(() => {
    return window.eagle.onMpvAudioState((s) => {
      setMpvState(s);
      if (activeAudioBackend === 'mpv' && s.assetId && s.assetId === playingAssetId) {
        setIsPlaying(!s.paused && s.active);
        if (s.ended && mpvEndedGuardRef.current !== s.assetId) {
          mpvEndedGuardRef.current = s.assetId;
          if (audioLoop || settings.onTrackEnded === 'loop') return;
          if (settings.onTrackEnded === 'stop') {
            setIsPlaying(false);
          } else {
            stepTrack(1, true);
          }
        }
      }
    });
  }, [activeAudioBackend, playingAssetId, audioLoop, settings.onTrackEnded, stepTrack]);

  // Sync playback & UI state to macOS Menu Bar Tray & Dock menu
  useEffect(() => {
    window.eagle.syncTrayPlayback({
      assetId: playingAsset?.id ?? null,
      mediaType: playingAsset?.media_type ?? '',
      title: playingAsset?.name || '',
      subtitle: playingAsset?.folder_name || '',
      isPlaying,
      hasTrack: Boolean(playingAsset),
      immersiveOpen,
      muted: audioMuted,
      loop: audioLoop,
    });
  }, [playingAsset?.id, playingAsset?.media_type, playingAsset?.name, playingAsset?.folder_name, isPlaying, immersiveOpen, audioMuted, audioLoop]);

  // Listen for setting updates initiated from Tray/Dock menu
  useEffect(() => {
    return window.eagle.onSettingsUpdated((s) => {
      setSettings((prev) => ({ ...prev, ...s }));
    });
  }, []);

  // Listen to macOS Menu Bar Tray & Dock right-click commands
  useEffect(() => {
    return window.eagle.onTrayCommand((cmd) => {
      if (cmd === 'toggle-play') {
        handleTogglePlay();
      } else if (cmd === 'next') {
        stepTrack(1, true);
      } else if (cmd === 'prev') {
        stepTrack(-1, true);
      } else if (cmd === 'toggle-immersive') {
        if (!playingAsset) return;
        if (playingAssetId !== playingAsset.id) {
          setPlayingAssetId(playingAsset.id);
          setPlayingAssetObj(playingAsset);
        }
        if (!immersiveOpen && playingAsset.media_type === 'video') {
          pauseAudio();
          setLightboxAssetId(null);
          window.eagle.mpvVideoClose().catch(() => {});
        }
        setImmersiveOpen((v) => !v);
      } else if (cmd === 'toggle-mute') {
        setAudioMuted((prev) => {
          const next = !prev;
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetMuted(next).catch(() => {});
          }
          return next;
        });
      } else if (cmd === 'toggle-loop') {
        setAudioLoop((prev) => {
          const next = !prev;
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetLoop(next).catch(() => {});
          }
          return next;
        });
      } else if (cmd === 'open-settings') {
        setSettingsOpen(true);
      } else if (cmd === 'quick-jump') {
        setQuickJumpOpen(true);
      }
    });
  }, [handleTogglePlay, stepTrack, playingAsset, playingAssetId, immersiveOpen, activeAudioBackend, pauseAudio]);

  const handleUpdateNotes = useCallback(async (assetId: number, notes: string) => {
    await window.eagle.updateAsset(assetId, { notes });
    setAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, notes } : a)));
    setPlayingAssetObj((prev) => (prev && prev.id === assetId ? { ...prev, notes } : prev));
  }, []);

  const handleRateAsset = useCallback(async (asset: Asset, rating: number) => {
    await window.eagle.updateAsset(asset.id, { rating });
    setAssets((prev) => prev.map((a) => (a.id === asset.id ? { ...a, rating } : a)));
    setPlayingAssetObj((prev) => (prev && prev.id === asset.id ? { ...prev, rating } : prev));
  }, []);

  const handleToggleFavorite = useCallback(
    async (asset: Asset) => {
      const next = asset.is_favorite ? 0 : 1;
      await window.eagle.updateAsset(asset.id, { is_favorite: next });
      setAssets((prev) => prev.map((a) => (a.id === asset.id ? { ...a, is_favorite: next } : a)));
      setPlayingAssetObj((prev) => (prev && prev.id === asset.id ? { ...prev, is_favorite: next } : prev));
      loadSidebarData();
    },
    [loadSidebarData]
  );

  const handleAddTag = useCallback(
    async (assetId: number, tagName: string) => {
      const tag = await window.eagle.addTagToAsset(assetId, tagName);
      setAssets((prev) =>
        prev.map((a) =>
          a.id === assetId && !a.tags.some((t) => t.id === tag.id) ? { ...a, tags: [...a.tags, tag] } : a
        )
      );
      loadSidebarData();
    },
    [loadSidebarData]
  );

  const handleRemoveTag = useCallback(
    async (assetId: number, tagId: number) => {
      await window.eagle.removeTagFromAsset(assetId, tagId);
      setAssets((prev) =>
        prev.map((a) => (a.id === assetId ? { ...a, tags: a.tags.filter((t) => t.id !== tagId) } : a))
      );
      loadSidebarData();
    },
    [loadSidebarData]
  );

  const handleBatchTag = useCallback(
    async (tagName: string) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await window.eagle.batchAddTag(ids, tagName);
      await loadAssets();
      await loadSidebarData();
      showToast(`已为 ${ids.length} 项添加标签 #${tagName}`);
    },
    [selectedIds, loadAssets, loadSidebarData, showToast]
  );

  const handleBatchRate = useCallback(
    async (rating: number) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await window.eagle.batchUpdateAssets(ids, { rating });
      setAssets((prev) => prev.map((a) => (selectedIds.has(a.id) ? { ...a, rating } : a)));
      showToast(`已批量评分 ${rating}★`);
    },
    [selectedIds, showToast]
  );

  const handleBatchTrash = useCallback(
    async (restore = false) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await window.eagle.batchUpdateAssets(ids, { is_deleted: restore ? 0 : 1 });
      setSelectedIds(new Set());
      await loadAssets();
      await loadSidebarData();
      showToast(restore ? `已还原 ${ids.length} 项` : `已将 ${ids.length} 项移入回收站`);
    },
    [selectedIds, loadAssets, loadSidebarData, showToast]
  );

  // Drag & Drop files from Finder directly into Free-eagle window
  const handleWindowDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      const paths = files.map((f) => (f as File & { path?: string }).path).filter((p): p is string => Boolean(p));
      if (paths.length === 0) return;
      const targetFolderId = activeNav.type === 'folder' ? activeNav.folderId : null;
      const res = await window.eagle.importDroppedPaths(paths, targetFolderId);
      if (res.imported > 0) {
        await loadSidebarData();
        await loadAssets();
        showToast(`已成功导入 ${res.imported} 项`);
      }
    },
    [activeNav, loadSidebarData, loadAssets, showToast]
  );

  // Global Eagle Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (quickJumpOpen) {
          e.preventDefault();
          setQuickJumpOpen(false);
          return;
        }
        if (quickTagOpen) {
          e.preventDefault();
          setQuickTagOpen(false);
          return;
        }
        if (tagManagerOpen) {
          e.preventDefault();
          setTagManagerOpen(false);
          return;
        }
        if (duplicatesOpen) {
          e.preventDefault();
          setDuplicatesOpen(false);
          return;
        }
        if (aiModalOpen) {
          e.preventDefault();
          setAiModalOpen(false);
          return;
        }
        if (smartFolderModal.open) {
          e.preventDefault();
          setSmartFolderModal({ open: false, editing: null });
          return;
        }
      }
      if (
        isInput ||
        hasTopModalOpen
      ) {
        return;
      }

      if (e.key.toLowerCase() === 'l' && playingAsset && (playingAsset.media_type === 'music' || playingAsset.media_type === 'sfx' || playingAsset.media_type === 'video')) {
        e.preventDefault();
        if (!immersiveOpen) {
          if (playingAssetId !== playingAsset.id) {
            setPlayingAssetId(playingAsset.id);
            setPlayingAssetObj(playingAsset);
          }
          if (playingAsset.media_type === 'video') {
            pauseAudio();
          }
        }
        setImmersiveOpen((v) => !v);
        return;
      }
      if (immersiveOpen && playingAsset?.media_type === 'video' && (e.code === 'Space' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(new Set(assets.map((a) => a.id)));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && primarySelectedAsset) {
        e.preventDefault();
        const ok = await window.eagle.copyFileToClipboard(primarySelectedAsset.path);
        if (ok) showToast('已复制文件到剪贴板（可直接粘贴到剪映 / Finder）');
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        const res = await window.eagle.pasteClipboardImage(activeNav.type === 'folder' ? activeNav.folderId : null);
        if (res.imported) {
          await loadSidebarData();
          await loadAssets();
          showToast('已从剪贴板导入图片');
        }
        return;
      }
      if (e.key.toLowerCase() === 't' && selectedIds.size > 0) {
        e.preventDefault();
        setQuickTagOpen(true);
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedIds.size > 0 && activeNav.type !== 'trash') {
        e.preventDefault();
        handleBatchTrash(false);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepTrack(1, settings.autoPlayOnStep);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepTrack(-1, settings.autoPlayOnStep);
      } else if (e.key === 'ArrowRight' && !lightboxAssetId) {
        e.preventDefault();
        if (activeAudioBackend === 'mpv' && mpvState) {
          window.eagle.mpvAudioSeek(Math.min(mpvState.duration || 99999, (mpvState.currentTime || 0) + settings.seekStepSeconds));
        } else if (audioRef.current) {
          audioRef.current.currentTime = Math.min(
            audioRef.current.duration || 0,
            audioRef.current.currentTime + settings.seekStepSeconds
          );
        }
      } else if (e.key === 'ArrowLeft' && !lightboxAssetId) {
        e.preventDefault();
        if (activeAudioBackend === 'mpv' && mpvState) {
          window.eagle.mpvAudioSeek(Math.max(0, (mpvState.currentTime || 0) - settings.seekStepSeconds));
        } else if (audioRef.current) {
          audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - settings.seekStepSeconds);
        }
      } else if (e.key >= '1' && e.key <= '5' && primarySelectedAsset) {
        handleRateAsset(primarySelectedAsset, Number(e.key));
      } else if (e.key.toLowerCase() === 'f' && primarySelectedAsset) {
        handleToggleFavorite(primarySelectedAsset);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    assets,
    primarySelectedAsset,
    selectedIds,
    activeNav,
    quickJumpOpen,
    quickTagOpen,
    tagManagerOpen,
    duplicatesOpen,
    aiModalOpen,
    settingsOpen,
    settings.autoPlayOnStep,
    settings.seekStepSeconds,
    activeAudioBackend,
    mpvState,
    immersiveOpen,
    hasTopModalOpen,
    playingAsset,
    playingAssetId,
    pauseAudio,
    smartFolderModal.open,
    lightboxAssetId,
    handleTogglePlay,
    stepTrack,
    handleRateAsset,
    handleToggleFavorite,
    handleBatchTrash,
    loadSidebarData,
    loadAssets,
    showToast,
  ]);

  const activeFilterCount =
    selectedTagIds.length +
    excludeTagIds.length +
    (extFilter !== 'all' ? 1 : 0) +
    (colorHex ? 1 : 0) +
    (aspectRatio !== 'all' ? 1 : 0) +
    (qualityFilter !== 'all' ? 1 : 0);

  const headerTitle = useMemo(() => {
    if (activeNav.type === 'all') return '全部素材';
    if (activeNav.type === 'recent') return '最近浏览';
    if (activeNav.type === 'random') return '随机探索';
    if (activeNav.type === 'favorites') return '收藏夹';
    if (activeNav.type === 'untagged') return '未打标签';
    if (activeNav.type === 'trash') return '回收站';
    if (activeNav.type === 'smart') return activeSmartFolder?.name || '智能文件夹';
    if (activeNav.type === 'folder') return activeFolder?.display_name || '文件夹';
    if (activeNav.type === 'tag') {
      const t = tags.find((x) => x.id === activeNav.tagId);
      return t ? `# ${t.name}` : '标签';
    }
    return 'Free-eagle';
  }, [activeNav, activeFolder, activeSmartFolder, tags]);

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-main)', color: 'var(--text-primary)' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleWindowDrop}
      onClick={() => contextMenu && setContextMenu(null)}
    >
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => {
          if (activeAudioBackend !== 'html5' || !playingAssetId) return;
          const now = Date.now();
          if (now - lastTrayTimeSentRef.current < 180) return;
          lastTrayTimeSentRef.current = now;
          window.eagle.syncTrayTime(playingAssetId, e.currentTarget.currentTime || 0);
        }}
        onSeeked={(e) => {
          if (activeAudioBackend !== 'html5' || !playingAssetId) return;
          lastTrayTimeSentRef.current = Date.now();
          window.eagle.syncTrayTime(playingAssetId, e.currentTarget.currentTime || 0);
        }}
        onError={() => {
          setIsPlaying(false);
          if (playingAsset) {
            showToast(`「${playingAsset.name}」播放出错，可在「体检」中检查文件是否有效`);
          }
        }}
      />

      <div className="flex-1 flex min-h-0">
        {showSidebar && (
          <Sidebar
            libraries={libraries}
            folders={folders}
            smartFolders={smartFolders}
            tags={tags}
            stats={stats}
            activeNav={activeNav}
            mediaTypeFilter={mediaTypeFilter}
            theme={theme}
            onChangeTheme={setTheme}
            onSelectNav={(nav) => {
              setActiveNav(nav);
              setSelectedIds(new Set());
            }}
            onSelectMediaType={setMediaTypeFilter}
            onAddLibrary={async (type) => {
              const res = await window.eagle.addLibraryDialog(type);
              if (res) {
                await loadSidebarData();
                showToast(`已导入 ${res.folders.length} 个文件夹`);
              }
            }}
            onImportEagleLibrary={async () => {
              const res = await window.eagle.importEagleLibraryDialog();
              if (res) {
                await loadSidebarData();
                await loadAssets();
                showToast(`已无损导入 Eagle 库：共 ${res.imported} 项素材`);
              }
            }}
            onToggleAutoWatch={async (libId, cur) => {
              await window.eagle.setLibraryAutoWatch(libId, !cur);
              await loadSidebarData();
              showToast(!cur ? '已开启实时目录监听' : '已关闭实时目录监听');
            }}
            onRefreshLibrary={async (libId) => {
              await window.eagle.refreshLibraryFolders(libId);
              await loadSidebarData();
              showToast('文件夹结构已刷新');
            }}
            onCreateVirtualFolder={async () => {
              const name = window.prompt('输入新建虚拟文件夹名称（用于一物多夹分类）：');
              if (!name?.trim() || !libraries[0]) return;
              await window.eagle.createVirtualFolder(libraries[0].id, name.trim());
              await loadSidebarData();
            }}
            onCreateSmartFolder={() => setSmartFolderModal({ open: true, editing: null })}
            onEditSmartFolder={(sf) => setSmartFolderModal({ open: true, editing: sf })}
            onDeleteSmartFolder={async (id) => {
              await window.eagle.deleteSmartFolder(id);
              if (activeNav.type === 'smart' && activeNav.smartFolderId === id) setActiveNav({ type: 'all' });
              await loadSidebarData();
            }}
            onOpenTagManager={() => setTagManagerOpen(true)}
            onOpenHealthCheck={() => setDuplicatesOpen(true)}
            onOpenAiTagger={() => setAiModalOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            defaultFoldersExpanded={settings.defaultFoldersExpanded}
          />
        )}

        <main className="flex-1 flex flex-col min-w-0">
          <TopBar
            title={headerTitle}
            subtitle={assets.length > 0 ? `共 ${assets.length} 项` : undefined}
            search={search}
            onSearchChange={setSearch}
            searchInputRef={searchInputRef}
            showFilterBar={showFilterBar}
            activeFilterCount={activeFilterCount}
            onToggleFilterBar={() => setShowFilterBar((v) => !v)}
            durationRange={durationRange}
            onDurationRangeChange={setDurationRange}
            minRating={minRating}
            onMinRatingChange={setMinRating}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            sortOrder={sortOrder}
            onToggleSortOrder={() => setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            cardSize={cardSize}
            onCardSizeChange={setCardSize}
            onOpenQuickJump={() => setQuickJumpOpen(true)}
            showSidebar={showSidebar}
            onToggleSidebar={() => setShowSidebar((v) => !v)}
            showInspector={showInspector}
            onToggleInspector={() => setShowInspector((v) => !v)}
            onMinimizeToTray={() => window.eagle.minimizeToTray()}
          />

          {showFilterBar && (
            <FilterBar
              tags={tags}
              extensions={extensions}
              selectedTagIds={selectedTagIds}
              excludeTagIds={excludeTagIds}
              tagMode={tagMode}
              ext={extFilter}
              colorHex={colorHex}
              aspectRatio={aspectRatio}
              qualityFilter={qualityFilter}
              onToggleTagId={(id, exclude) => {
                if (exclude) {
                  setSelectedTagIds((p) => p.filter((x) => x !== id));
                  setExcludeTagIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
                } else {
                  setExcludeTagIds((p) => p.filter((x) => x !== id));
                  setSelectedTagIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
                }
              }}
              onTagModeChange={setTagMode}
              onExtChange={setExtFilter}
              onColorHexChange={setColorHex}
              onAspectRatioChange={setAspectRatio}
              onQualityFilterChange={setQualityFilter}
              onReset={() => {
                setSelectedTagIds([]);
                setExcludeTagIds([]);
                setExtFilter('all');
                setColorHex('');
                setAspectRatio('all');
                setQualityFilter('all');
                setDurationRange('all');
                setMinRating(0);
              }}
            />
          )}

          <AssetList
            assets={assets}
            selectedIds={selectedIds}
            focusAssetId={lastSelectedId}
            revealTrigger={revealAssetTick}
            playingAssetId={playingAssetId}
            isPlaying={isPlaying}
            viewMode={viewMode}
            cardSize={cardSize}
            isTrashView={activeNav.type === 'trash'}
            activeFolder={activeFolder}
            scanProgress={scanProgress}
            totalFolders={stats.totalFolders}
            scannedFolders={stats.scannedFolders}
            onSelectAsset={handleSelectAsset}
            onPlayAsset={playAsset}
            onOpenLightbox={openLightbox}
            onToggleFavorite={handleToggleFavorite}
            onRateAsset={handleRateAsset}
            onUpdateNotes={handleUpdateNotes}
            onScanFolder={async (fid) => {
              await window.eagle.scanFolder(fid);
              await loadSidebarData();
              await loadAssets();
            }}
            onScanAllFolders={async () => {
              const unscanned = folders.filter((f) => !f.is_virtual && f.scanned === 0);
              for (const f of unscanned) {
                await window.eagle.scanFolder(f.id);
              }
              await loadSidebarData();
              await loadAssets();
            }}
            onOpenQuickTag={() => setQuickTagOpen(true)}
            onBatchRate={handleBatchRate}
            onBatchTrash={handleBatchTrash}
            onEmptyTrash={async () => {
              await window.eagle.emptyTrash();
              await loadAssets();
              await loadSidebarData();
              showToast('已清空回收站索引');
            }}
            onContextMenu={(asset, x, y) => {
              if (!selectedIds.has(asset.id)) {
                setSelectedIds(new Set([asset.id]));
                setLastSelectedId(asset.id);
              }
              setContextMenu({ asset, x, y });
            }}
          />
        </main>

        {showInspector && (
          <Inspector
            asset={primarySelectedAsset}
            allTags={tags}
            folders={folders}
            mpvAvailable={mpvStatus.available}
            getCurrentPlaybackTime={() =>
              activeAudioBackend === 'mpv' && mpvState ? mpvState.currentTime || 0 : audioRef.current?.currentTime || 0
            }
            onRate={handleRateAsset}
            onToggleFavorite={handleToggleFavorite}
            onAddTag={handleAddTag}
            onRemoveTag={handleRemoveTag}
            onUpdateNotes={handleUpdateNotes}
            onRenameAsset={async (assetId, name) => {
              await window.eagle.updateAsset(assetId, { name });
              setAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, name } : a)));
              setPlayingAssetObj((prev) => (prev && prev.id === assetId ? { ...prev, name } : prev));
            }}
            onAddToFolder={async (assetId, folderId) => {
              await window.eagle.batchAddToFolder([assetId], folderId);
              await loadSidebarData();
              showToast('已加入目标文件夹');
            }}
            onOpenLightbox={openLightbox}
            onOpenMpvCinema={openMpvCinema}
            onReprobeMeta={(id) => reprobeAssetMeta(id, true)}
            onToast={showToast}
          />
        )}
      </div>

      <WaveformPlayer
        asset={playingAsset}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onNext={() => stepTrack(1, true)}
        onPrev={() => stepTrack(-1, true)}
        onStop={() => setIsPlaying(false)}
        audioRef={audioRef}
        activeBackend={activeAudioBackend}
        mpvState={mpvState}
        mpvAvailable={mpvStatus.available}
        mpvAudioDevices={mpvAudioDevices}
        webAudioDevices={webAudioDevices}
        settings={settings}
        volume={audioVolume}
        muted={audioMuted}
        loop={audioLoop}
        speed={audioSpeed}
        chorusPreview={chorusPreview}
        chorusMode={settings.chorusMode}
        onTrackEnded={settings.onTrackEnded}
        onToggleChorusPreview={() => setChorusPreview((v) => !v)}
        onSeek={(sec) => {
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSeek(sec).catch(() => {});
          } else if (audioRef.current) {
            audioRef.current.currentTime = sec;
          }
        }}
        onVolumeChange={(vol) => {
          setAudioVolume(vol);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetVolume(vol).catch(() => {});
          }
        }}
        onMutedChange={(m) => {
          setAudioMuted(m);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetMuted(m).catch(() => {});
          }
        }}
        onLoopChange={(l) => {
          setAudioLoop(l);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetLoop(l).catch(() => {});
          }
        }}
        onSpeedChange={(sp) => {
          setAudioSpeed(sp);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetSpeed(sp).catch(() => {});
          }
        }}
        onUpdateSettings={handleUpdateSettings}
        onRefreshAudioDevices={refreshAudioDevices}
        onOpenImmersive={() => {
          if (!playingAsset) return;
          if (playingAssetId !== playingAsset.id) {
            setPlayingAssetId(playingAsset.id);
            setPlayingAssetObj(playingAsset);
          }
          if (playingAsset.media_type === 'video') {
            pauseAudio();
            setLightboxAssetId(null);
            window.eagle.mpvVideoClose().catch(() => {});
          }
          setImmersiveOpen((v) => !v);
        }}
        onWaveformComputed={async (assetId, peaksJson, duration) => {
          await window.eagle.updateAsset(assetId, {
            waveform_json: peaksJson,
            ...(duration > 0 ? { duration } : {}),
          });
          setAssets((prev) =>
            prev.map((a) =>
              a.id === assetId
                ? { ...a, waveform_json: peaksJson, duration: duration > 0 ? duration : a.duration }
                : a
            )
          );
          setPlayingAssetObj((prev) =>
            prev && prev.id === assetId
              ? { ...prev, waveform_json: peaksJson, duration: duration > 0 ? duration : prev.duration }
              : prev
          );
        }}
        onUpdateMarkers={async (assetId, markers: AssetMarker[]) => {
          const markers_json = JSON.stringify(markers);
          await window.eagle.updateAsset(assetId, { markers_json });
          setAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, markers_json } : a)));
          setPlayingAssetObj((prev) => (prev && prev.id === assetId ? { ...prev, markers_json } : prev));
        }}
      />

      {/* Context Menu */}
      {contextMenu && (
        <div
          className="fixed z-50 w-48 rounded-xl border border-white/15 shadow-2xl py-1.5 text-[12px]"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 200),
            top: Math.min(contextMenu.y, window.innerHeight - 240),
            backgroundColor: 'var(--bg-elevated)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              playAsset(contextMenu.asset);
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-blue-600/30"
          >
            播放 / 预览
          </button>
          {contextMenu.asset.media_type === 'video' && mpvStatus.available && (
            <button
              onClick={() => {
                openMpvCinema(contextMenu.asset);
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-purple-600/30 text-purple-300"
            >
              用 mpv 影院硬解播放
            </button>
          )}
          <button
            onClick={() => {
              setQuickTagOpen(true);
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-blue-600/30"
          >
            快速打标签 (T)
          </button>
          <button
            onClick={async () => {
              await window.eagle.copyFileToClipboard(contextMenu.asset.path);
              showToast('已复制文件（可 ⌘V 粘贴到剪映/Finder）');
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-blue-600/30"
          >
            复制文件 (⌘C)
          </button>
          <button
            onClick={() => {
              window.eagle.copyText(contextMenu.asset.path);
              showToast('已复制文件路径');
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-blue-600/30"
          >
            复制路径
          </button>
          <button
            onClick={() => {
              window.eagle.showInFinder(contextMenu.asset.path);
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-blue-600/30"
          >
            在 Finder 中显示
          </button>
          {(contextMenu.asset.media_type === 'music' || contextMenu.asset.media_type === 'sfx') && (
            <button
              onClick={async () => {
                const nextType = contextMenu.asset.media_type === 'music' ? 'sfx' : 'music';
                const ids = selectedIds.has(contextMenu.asset.id) ? Array.from(selectedIds) : [contextMenu.asset.id];
                await window.eagle.batchUpdateAssets(ids, { media_type: nextType } as Record<string, unknown>);
                await loadSidebarData();
                await loadAssets();
                showToast(`已将 ${ids.length} 项归类为${nextType === 'music' ? '音乐' : '音效'}`);
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-600/30"
            >
              {contextMenu.asset.media_type === 'music' ? '改为「音效」分类' : '改为「音乐」分类'}
            </button>
          )}
          <div className="my-1 border-t border-white/10" />
          <button
            onClick={() => {
              handleBatchTrash(activeNav.type === 'trash');
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-rose-500/25 text-rose-400"
          >
            {activeNav.type === 'trash' ? '还原选中项' : '移入回收站'}
          </button>
        </div>
      )}

      {/* Modals */}
      <QuickJumpModal
        open={quickJumpOpen}
        folders={folders}
        smartFolders={smartFolders}
        tags={tags}
        onClose={() => setQuickJumpOpen(false)}
        onJumpFolder={(fid) => setActiveNav({ type: 'folder', folderId: fid })}
        onJumpSmartFolder={(sfid) => setActiveNav({ type: 'smart', smartFolderId: sfid })}
        onJumpTag={(tid) => setActiveNav({ type: 'tag', tagId: tid })}
      />

      <QuickTagModal
        open={quickTagOpen}
        selectedCount={selectedIds.size}
        allTags={tags}
        onClose={() => setQuickTagOpen(false)}
        onApplyTag={handleBatchTag}
      />

      <SmartFolderModal
        open={smartFolderModal.open}
        editing={smartFolderModal.editing}
        tags={tags}
        onClose={() => setSmartFolderModal({ open: false, editing: null })}
        onSave={async (name, color, rules: SmartFolderRules, id) => {
          if (id) await window.eagle.updateSmartFolder(id, name, color, rules);
          else await window.eagle.createSmartFolder(name, color, rules);
          await loadSidebarData();
          showToast('智能文件夹已保存');
        }}
      />

      <TagManagerModal
        open={tagManagerOpen}
        tags={tags}
        onClose={() => setTagManagerOpen(false)}
        onRefresh={() => {
          loadSidebarData();
          loadAssets();
        }}
      />

      <DuplicateModal
        open={duplicatesOpen}
        onClose={() => setDuplicatesOpen(false)}
        onMerged={() => {
          loadSidebarData();
          loadAssets();
          showToast('已完成合并与整理（原文件未删除）');
        }}
      />

      <AiTagModal
        open={aiModalOpen}
        selectedAssetIds={Array.from(selectedIds)}
        onClose={() => setAiModalOpen(false)}
        onFinished={(msg) => {
          loadSidebarData();
          loadAssets();
          showToast(msg);
        }}
      />

      <LightboxModal
        asset={lightboxAsset}
        videoAutoPlay={settings.videoAutoPlay}
        videoMutedDefault={settings.videoMutedDefault}
        webAudioDeviceId={settings.webAudioDeviceId}
        mpvAvailable={mpvStatus.available}
        onOpenMpvCinema={openMpvCinema}
        onClose={() => setLightboxAssetId(null)}
        onPrev={() => stepTrack(-1, true)}
        onNext={() => stepTrack(1, true)}
        onToast={showToast}
      />

      <ImmersivePlayer
        open={immersiveOpen}
        suspended={hasTopModalOpen}
        asset={playingAsset}
        isPlaying={isPlaying}
        audioRef={audioRef}
        activeBackend={activeAudioBackend}
        mpvState={mpvState}
        mpvAvailable={mpvStatus.available}
        mpvAudioDevices={mpvAudioDevices}
        settings={settings}
        volume={audioVolume}
        muted={audioMuted}
        loop={audioLoop}
        speed={audioSpeed}
        chorusPreview={chorusPreview}
        onClose={() => {
          setImmersiveOpen(false);
          if (playingAssetId) {
            setSelectedIds(new Set([playingAssetId]));
            setLastSelectedId(playingAssetId);
            setRevealAssetTick((t) => t + 1);
          }
        }}
        onTogglePlay={handleTogglePlay}
        onNext={() => stepTrack(1, true)}
        onPrev={() => stepTrack(-1, true)}
        onSeekAudio={(sec) => {
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSeek(sec).catch(() => {});
          } else if (audioRef.current) {
            audioRef.current.currentTime = sec;
          }
        }}
        onVolumeChange={(vol) => {
          setAudioVolume(vol);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetVolume(vol).catch(() => {});
          }
        }}
        onMutedChange={(m) => {
          setAudioMuted(m);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetMuted(m).catch(() => {});
          }
        }}
        onLoopChange={(l) => {
          setAudioLoop(l);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetLoop(l).catch(() => {});
          }
        }}
        onSpeedChange={(sp) => {
          setAudioSpeed(sp);
          if (activeAudioBackend === 'mpv') {
            window.eagle.mpvAudioSetSpeed(sp).catch(() => {});
          }
        }}
        onToggleChorusPreview={() => setChorusPreview((v) => !v)}
        onUpdateSettings={handleUpdateSettings}
        onRate={handleRateAsset}
        onToggleFavorite={handleToggleFavorite}
        onUpdateMarkers={async (assetId, markers: AssetMarker[]) => {
          const markers_json = JSON.stringify(markers);
          await window.eagle.updateAsset(assetId, { markers_json });
          setAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, markers_json } : a)));
          setPlayingAssetObj((prev) => (prev && prev.id === assetId ? { ...prev, markers_json } : prev));
        }}
        onWaveformComputed={async (assetId, peaksJson, duration) => {
          await window.eagle.updateAsset(assetId, {
            waveform_json: peaksJson,
            ...(duration > 0 ? { duration } : {}),
          });
          setAssets((prev) =>
            prev.map((a) =>
              a.id === assetId
                ? { ...a, waveform_json: peaksJson, duration: duration > 0 ? duration : a.duration }
                : a
            )
          );
          setPlayingAssetObj((prev) =>
            prev && prev.id === assetId
              ? { ...prev, waveform_json: peaksJson, duration: duration > 0 ? duration : prev.duration }
              : prev
          );
        }}
        onCoverFound={(assetId, coverPath) => {
          setAssets((prev) => prev.map((a) => (a.id === assetId && !a.thumbnail_path ? { ...a, thumbnail_path: coverPath } : a)));
          setPlayingAssetObj((prev) => (prev && prev.id === assetId && !prev.thumbnail_path ? { ...prev, thumbnail_path: coverPath } : prev));
        }}
        onOpenMpvCinema={openMpvCinema}
        onMinimizeToTray={() => window.eagle.minimizeToTray()}
        onToast={showToast}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        theme={theme}
        libraries={libraries}
        mpvStatus={mpvStatus}
        mpvAudioDevices={mpvAudioDevices}
        webAudioDevices={webAudioDevices}
        onRefreshAudioDevices={refreshAudioDevices}
        onClose={() => setSettingsOpen(false)}
        onChangeTheme={setTheme}
        onUpdateSettings={handleUpdateSettings}
        onResetColumnWidths={() => localStorage.removeItem('fe-col-widths')}
        onToggleAutoWatch={async (libId, cur) => {
          await window.eagle.setLibraryAutoWatch(libId, !cur);
          await loadSidebarData();
        }}
        onRefreshLibrary={async (libId) => {
          await window.eagle.refreshLibraryFolders(libId);
          await loadSidebarData();
          showToast('文件夹结构已刷新');
        }}
        onRemoveLibrary={async (libId) => {
          await window.eagle.removeLibrary(libId);
          await loadSidebarData();
          await loadAssets();
          showToast('已从索引移除该素材库');
        }}
        onReclassified={async (msg) => {
          await loadSidebarData();
          await loadAssets();
          showToast(msg);
        }}
        onToast={showToast}
      />

      {/* Global Background Scan / Eagle Import Progress Banner */}
      {scanProgress && !scanProgress.done && (
        <div className="fixed bottom-24 right-6 z-50 w-72 rounded-xl border border-blue-500/35 bg-[#1b2230]/95 backdrop-blur p-3 shadow-2xl text-[12px]">
          <div className="flex items-center justify-between text-blue-300 mb-1.5">
            <span className="truncate font-medium">正在导入 {scanProgress.folderName}</span>
            <span className="tabular-nums shrink-0 ml-2">
              {scanProgress.current}/{scanProgress.total}
            </span>
          </div>
          <div className="w-full h-1.5 bg-black/40 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all duration-150"
              style={{
                width: `${scanProgress.total > 0 ? (scanProgress.current / scanProgress.total) * 100 : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-blue-600 text-white text-[12px] font-medium shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
};
