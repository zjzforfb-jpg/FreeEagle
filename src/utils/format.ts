export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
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
