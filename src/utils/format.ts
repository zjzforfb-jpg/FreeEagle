import type { Asset } from '../types';

export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function formatSampleRate(hz?: number): string {
  if (!hz || hz <= 0) return '';
  if (hz >= 1000000) return `${(hz / 1000000).toFixed(1)} MHz`;
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

export function formatBitDepth(bits?: number): string {
  if (!bits || bits <= 0) return '';
  if (bits === 1) return '1-bit DSD';
  return `${bits}-bit`;
}

export function formatChannels(channels?: number, layout?: string): string {
  if (layout) {
    if (layout === 'stereo') return '2.0 立体声';
    if (layout === 'mono') return '1.0 单声道';
    return `${layout}`;
  }
  if (!channels || channels <= 0) return '';
  if (channels === 1) return '单声道';
  if (channels === 2) return '立体声';
  return `${channels} 声道`;
}

export function isHiResAudio(asset: Pick<Asset, 'sample_rate' | 'bit_depth' | 'ext'> & { audio_codec?: string }): boolean {
  const ext = (asset.ext || '').toLowerCase();
  if (ext === 'dsf' || ext === 'dff') return true;
  if (!isLosslessAudio(asset)) return false;
  if ((asset.sample_rate || 0) > 48000) return true;
  if ((asset.bit_depth || 0) >= 24 && (asset.sample_rate || 0) >= 44100) return true;
  return false;
}

const LOSSLESS_EXTS = new Set(['flac', 'wav', 'aiff', 'aif', 'alac', 'ape', 'wv', 'dsf', 'dff']);
export function isLosslessAudio(asset: Pick<Asset, 'ext'> & { audio_codec?: string }): boolean {
  const ext = (asset.ext || '').toLowerCase();
  const codec = (asset.audio_codec || '').toLowerCase();
  if (LOSSLESS_EXTS.has(ext)) return true;
  if (['flac', 'alac', 'ape', 'wavpack'].includes(codec)) return true;
  if (codec.startsWith('pcm_') || codec.startsWith('dsd_')) return true;
  return false;
}

const CINEMA_VIDEO_EXTS = new Set(['mkv', 'avi', 'ts', 'm2ts', 'rmvb', 'flv', 'mpg', 'mpeg', 'wmv']);
export function isCinemaVideo(asset: Pick<Asset, 'ext' | 'hdr_type' | 'video_codec' | 'size'>): boolean {
  const ext = (asset.ext || '').toLowerCase();
  if (CINEMA_VIDEO_EXTS.has(ext)) return true;
  if (asset.hdr_type) return true;
  const codec = (asset.video_codec || '').toLowerCase();
  if (codec.includes('hevc') || codec.includes('h265') || codec.includes('prores') || codec.includes('av1')) {
    return true;
  }
  if ((asset.size || 0) > 300 * 1024 * 1024) return true;
  return false;
}

export function formatAudioSpecShort(asset: Pick<Asset, 'sample_rate' | 'bit_depth' | 'audio_codec' | 'ext'>): string {
  const parts: string[] = [];
  if (asset.audio_codec) parts.push(asset.audio_codec);
  else if (asset.ext) parts.push(asset.ext.toUpperCase());
  const bd = isLosslessAudio(asset) ? formatBitDepth(asset.bit_depth) : '';
  const sr = formatSampleRate(asset.sample_rate);
  if (bd && sr) parts.push(`${bd} / ${sr}`);
  else if (sr) parts.push(sr);
  else if (bd) parts.push(bd);
  return parts.join(' · ');
}

export async function applyMediaSinkId(el: HTMLMediaElement | null, deviceId: string): Promise<void> {
  if (!el || !deviceId) return;
  const target = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof target.setSinkId === 'function') {
    try {
      await target.setSinkId(deviceId);
    } catch {
      // ignore unsupported or disconnected device
    }
  }
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext {
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioContext();
  }
  return sharedAudioCtx;
}

/**
 * Decode an audio URL into normalized waveform peaks (0.05..1.0)
 */
export async function computeWaveformPeaks(
  url: string,
  barCount = 120,
  signal?: AbortSignal
): Promise<{ peaks: number[]; duration: number }> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('Failed to fetch audio');
  const arrayBuffer = await res.arrayBuffer();
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const audioBuffer = await getAudioCtx().decodeAudioData(arrayBuffer);
  const channelData = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
  const peaks: number[] = [];

  let maxPeak = 0.01;
  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    let sum = 0;
    const step = Math.max(1, Math.floor(blockSize / 64));
    let count = 0;
    for (let j = 0; j < blockSize && start + j < channelData.length; j += step) {
      sum += Math.abs(channelData[start + j]);
      count++;
    }
    const avg = count > 0 ? sum / count : 0;
    if (avg > maxPeak) maxPeak = avg;
    peaks.push(avg);
  }

  const normalized = peaks.map((p) => Number(Math.max(0.06, Math.min(1, p / maxPeak)).toFixed(3)));
  return { peaks: normalized, duration: audioBuffer.duration };
}
