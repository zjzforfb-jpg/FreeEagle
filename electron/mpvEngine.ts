import { ChildProcess, execFile, spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { promisify } from 'util';
import type { AudioOutputDevice, MpvAudioState } from './types';

const execFileAsync = promisify(execFile);

const MPV_CANDIDATES = [
  path.join(process.resourcesPath || '', 'bin/mpv'),
  '/opt/homebrew/bin/mpv',
  '/usr/local/bin/mpv',
  'mpv',
];

let cachedMpvPath: string | null | undefined;

export function findMpvPath(): string | null {
  if (cachedMpvPath !== undefined) return cachedMpvPath;
  for (const cand of MPV_CANDIDATES) {
    if (!cand) continue;
    if (cand === 'mpv') {
      // Check PATH synchronously via common locations handled above; fallback tested in async if needed
      continue;
    }
    if (fs.existsSync(cand)) {
      cachedMpvPath = cand;
      return cand;
    }
  }
  cachedMpvPath = null;
  return null;
}

export async function listMpvAudioDevices(): Promise<AudioOutputDevice[]> {
  const mpv = findMpvPath();
  if (!mpv) return [{ id: 'auto', label: '系统默认音频输出' }];
  try {
    const { stdout } = await execFileAsync(mpv, ['--no-config', '--audio-device=help'], { timeout: 5000 });
    const devices: AudioOutputDevice[] = [];
    const lines = stdout.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*'([^']+)'\s+\((.+)\)\s*$/);
      if (!m) continue;
      const id = m[1];
      const desc = m[2];
      if (id === 'auto') {
        devices.push({ id: 'auto', label: '自动选择（跟随系统默认端口）' });
      } else if (id.startsWith('coreaudio/')) {
        devices.push({ id, label: `${desc} (CoreAudio)` });
      }
    }
    if (devices.length === 0) {
      devices.push({ id: 'auto', label: '自动选择（跟随系统默认端口）' });
    }
    return devices;
  } catch {
    return [{ id: 'auto', label: '系统默认音频输出' }];
  }
}

function buildChannelFilter(mode: 'stereo' | 'left' | 'right' | 'mono'): string {
  if (mode === 'left') return 'lavfi=[pan=stereo|c0=c0|c1=c0]';
  if (mode === 'right') return 'lavfi=[pan=stereo|c0=c1|c1=c1]';
  if (mode === 'mono') return 'lavfi=[pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1]';
  return '';
}

export interface MpvAudioPlayOptions {
  startTime?: number;
  volume?: number; // 0..200
  muted?: boolean;
  loop?: boolean;
  speed?: number;
  channelMode?: 'stereo' | 'left' | 'right' | 'mono';
  audioDevice?: string;
  exclusive?: boolean;
  highQualityResample?: boolean;
}

export class MpvAudioController {
  private proc: ChildProcess | null = null;
  private socket: net.Socket | null = null;
  private sockPath = `/tmp/freeeagle-mpv-audio-${process.pid}.sock`;
  private reqId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private buffer = '';
  private currentConfig = {
    audioDevice: 'auto',
    exclusive: false,
    highQualityResample: true,
  };
  private state: MpvAudioState = {
    active: false,
    assetId: null,
    paused: true,
    currentTime: 0,
    duration: 0,
    volume: 85,
    muted: false,
    engine: 'mpv',
    exclusive: false,
    deviceLabel: 'auto',
  };
  private lastEmitTime = 0;
  private onStateChange?: (state: MpvAudioState) => void;
  private startingPromise: Promise<void> | null = null;

  constructor(onStateChange?: (state: MpvAudioState) => void) {
    this.onStateChange = onStateChange;
  }

  public getState(): MpvAudioState {
    return { ...this.state };
  }

  private emit(force = false) {
    if (!this.onStateChange) return;
    const now = Date.now();
    if (!force && now - this.lastEmitTime < 110) return;
    this.lastEmitTime = now;
    this.onStateChange({ ...this.state });
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc && this.socket && !this.socket.destroyed) return;
    if (this.startingPromise) return this.startingPromise;

    this.startingPromise = (async () => {
      const mpv = findMpvPath();
      if (!mpv) throw new Error('未检测到 mpv，请运行 brew install mpv');

      this.cleanupSocketFile();
      const args = [
        '--no-config',
        '--no-video',
        '--idle=yes',
        '--no-terminal',
        '--keep-open=no',
        '--gapless-audio=yes',
        '--audio-pitch-correction=yes',
        `--audio-device=${this.currentConfig.audioDevice || 'auto'}`,
        `--audio-exclusive=${this.currentConfig.exclusive ? 'yes' : 'no'}`,
        `--input-ipc-server=${this.sockPath}`,
      ];
      if (this.currentConfig.highQualityResample) {
        args.push('--audio-swresample-o=resampler=soxr,precision=28');
      }

      const child = spawn(mpv, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      this.proc = child;
      child.stderr?.on('data', () => {});
      child.on('exit', () => {
        if (this.proc === child) {
          this.proc = null;
          this.socket?.destroy();
          this.socket = null;
          this.state.active = false;
          this.state.paused = true;
          this.emit(true);
        }
      });

      await this.connectSocketWithRetry();
      await Promise.all([
        this.command(['observe_property', 1, 'time-pos']),
        this.command(['observe_property', 2, 'duration']),
        this.command(['observe_property', 3, 'pause']),
        this.command(['observe_property', 4, 'audio-params']),
        this.command(['observe_property', 5, 'audio-out-params']),
      ]);
    })();

    try {
      await this.startingPromise;
    } finally {
      this.startingPromise = null;
    }
  }

  private async connectSocketWithRetry(): Promise<void> {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (fs.existsSync(this.sockPath)) {
        try {
          await new Promise<void>((resolve, reject) => {
            const sock = net.createConnection(this.sockPath);
            const onErr = (err: Error) => {
              sock.destroy();
              reject(err);
            };
            sock.once('error', onErr);
            sock.once('connect', () => {
              sock.off('error', onErr);
              this.attachSocket(sock);
              resolve();
            });
          });
          return;
        } catch {
          // retry
        }
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error('mpv IPC 连接超时');
  }

  private attachSocket(sock: net.Socket) {
    this.socket = sock;
    this.buffer = '';
    sock.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          this.handleIpcMessage(msg);
        } catch {
          // ignore malformed line
        }
      }
    });
    sock.on('close', () => {
      for (const [, p] of this.pending) {
        p.reject(new Error('mpv socket closed'));
      }
      this.pending.clear();
    });
  }

  private handleIpcMessage(msg: Record<string, unknown>) {
    if (typeof msg.request_id === 'number' && this.pending.has(msg.request_id)) {
      const p = this.pending.get(msg.request_id)!;
      this.pending.delete(msg.request_id);
      if (msg.error && msg.error !== 'success') {
        p.reject(new Error(String(msg.error)));
      } else {
        p.resolve(msg.data);
      }
      return;
    }

    const event = msg.event;
    if (event === 'property-change') {
      const name = msg.name;
      const data = msg.data;
      if (name === 'time-pos' && typeof data === 'number') {
        this.state.currentTime = data;
        this.state.ended = false;
        this.emit(false);
      } else if (name === 'duration' && typeof data === 'number') {
        this.state.duration = data;
        this.emit(true);
      } else if (name === 'pause' && typeof data === 'boolean') {
        this.state.paused = data;
        this.emit(true);
      } else if (name === 'audio-params' && data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        this.state.sourceParams = {
          samplerate: typeof d.samplerate === 'number' ? d.samplerate : undefined,
          format: typeof d.format === 'string' ? d.format : undefined,
          channels: typeof d.channels === 'string' ? d.channels : undefined,
        };
        this.emit(true);
      } else if (name === 'audio-out-params' && data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        this.state.outputParams = {
          samplerate: typeof d.samplerate === 'number' ? d.samplerate : undefined,
          format: typeof d.format === 'string' ? d.format : undefined,
          channels: typeof d.channels === 'string' ? d.channels : undefined,
        };
        this.emit(true);
      }
    } else if (event === 'end-file') {
      if (msg.reason === 'eof' && this.state.active) {
        this.state.paused = true;
        this.state.ended = true;
        this.emit(true);
      }
    }
  }

  private command(cmd: unknown[]): Promise<unknown> {
    if (!this.socket || this.socket.destroyed) {
      return Promise.reject(new Error('mpv socket not connected'));
    }
    const request_id = this.reqId++;
    const payload = JSON.stringify({ command: cmd, request_id }) + '\n';
    return new Promise((resolve, reject) => {
      this.pending.set(request_id, { resolve, reject });
      this.socket!.write(payload);
    });
  }

  public async reconfigureAudio(audioDevice: string, exclusive: boolean, highQualityResample: boolean) {
    const resampleChanged = this.currentConfig.highQualityResample !== highQualityResample;
    const exclusiveChanged = this.currentConfig.exclusive !== exclusive;
    this.currentConfig = { audioDevice: audioDevice || 'auto', exclusive, highQualityResample };
    this.state.exclusive = exclusive;
    this.state.deviceLabel = audioDevice || 'auto';

    if (!this.proc) return;
    if (resampleChanged || exclusiveChanged) {
      // Exclusive mode & swresample flags cleanly apply on process restart
      const wasActive = this.state.active;
      const prevPaused = this.state.paused;
      this.dispose();
      if (wasActive && !prevPaused) {
        await this.ensureStarted();
      }
      return;
    }

    try {
      await this.command(['set_property', 'audio-device', this.currentConfig.audioDevice]);
    } catch {
      // ignore
    }
  }

  public async playFile(assetId: number, filePath: string, opts: MpvAudioPlayOptions = {}): Promise<MpvAudioState> {
    const nextDev = opts.audioDevice ?? this.currentConfig.audioDevice;
    const nextExcl = opts.exclusive ?? this.currentConfig.exclusive;
    const nextHq = opts.highQualityResample ?? this.currentConfig.highQualityResample;

    if (
      nextDev !== this.currentConfig.audioDevice ||
      nextExcl !== this.currentConfig.exclusive ||
      nextHq !== this.currentConfig.highQualityResample
    ) {
      await this.reconfigureAudio(nextDev, nextExcl, nextHq);
    }

    await this.ensureStarted();

    this.state.active = true;
    this.state.assetId = assetId;
    this.state.currentTime = opts.startTime || 0;
    this.state.ended = false;
    this.state.error = undefined;
    this.state.exclusive = this.currentConfig.exclusive;
    this.state.deviceLabel = this.currentConfig.audioDevice;
    this.state.volume = opts.volume ?? this.state.volume;
    this.state.muted = opts.muted ?? this.state.muted;

    await this.command(['set_property', 'volume', this.state.volume]);
    await this.command(['set_property', 'mute', this.state.muted]);
    await this.command(['set_property', 'loop-file', opts.loop ? 'inf' : 'no']);
    await this.command(['set_property', 'speed', opts.speed ?? 1]);
    await this.command(['set_property', 'af', buildChannelFilter(opts.channelMode || 'stereo')]);
    await this.command(['set_property', 'pause', false]);

    if (opts.startTime && opts.startTime > 0) {
      await this.command(['loadfile', filePath, 'replace', -1, `start=${opts.startTime.toFixed(2)}`]).catch(() =>
        this.command(['loadfile', filePath, 'replace'])
      );
    } else {
      await this.command(['loadfile', filePath, 'replace']);
    }

    this.state.paused = false;
    this.emit(true);
    return this.getState();
  }

  public async setPaused(paused: boolean) {
    if (!this.proc || !this.socket) return;
    await this.command(['set_property', 'pause', paused]).catch(() => {});
    this.state.paused = paused;
    this.emit(true);
  }

  public async seek(seconds: number) {
    if (!this.proc || !this.socket) return;
    await this.command(['seek', Math.max(0, seconds), 'absolute']).catch(() => {});
    this.state.currentTime = Math.max(0, seconds);
    this.emit(true);
  }

  public async setVolume(vol0to200: number) {
    const clamped = Math.max(0, Math.min(200, Math.round(vol0to200)));
    this.state.volume = clamped;
    if (this.proc && this.socket) {
      await this.command(['set_property', 'volume', clamped]).catch(() => {});
    }
    this.emit(true);
  }

  public async setMuted(muted: boolean) {
    this.state.muted = muted;
    if (this.proc && this.socket) {
      await this.command(['set_property', 'mute', muted]).catch(() => {});
    }
    this.emit(true);
  }

  public async setLoop(loop: boolean) {
    if (this.proc && this.socket) {
      await this.command(['set_property', 'loop-file', loop ? 'inf' : 'no']).catch(() => {});
    }
  }

  public async setSpeed(speed: number) {
    if (this.proc && this.socket) {
      await this.command(['set_property', 'speed', Math.max(0.25, Math.min(4, speed))]).catch(() => {});
    }
  }

  public async setChannelMode(mode: 'stereo' | 'left' | 'right' | 'mono') {
    if (this.proc && this.socket) {
      await this.command(['set_property', 'af', buildChannelFilter(mode)]).catch(() => {});
    }
  }

  public async stop() {
    this.state.active = false;
    this.state.paused = true;
    this.state.currentTime = 0;
    this.state.ended = false;
    if (this.proc && this.socket) {
      await this.command(['stop']).catch(() => {});
    }
    this.emit(true);
  }

  private cleanupSocketFile() {
    try {
      if (fs.existsSync(this.sockPath)) fs.unlinkSync(this.sockPath);
    } catch {
      // ignore
    }
  }

  public dispose() {
    this.state.active = false;
    this.state.paused = true;
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
    if (this.proc) {
      try {
        this.proc.kill('SIGTERM');
      } catch {}
      this.proc = null;
    }
    this.cleanupSocketFile();
  }
}

export interface MpvVideoOpenOptions {
  qualityPreset?: 'high' | 'balanced' | 'fast';
  hdrToneMapping?: boolean;
  audioDevice?: string;
  exclusive?: boolean;
  muted?: boolean;
  volume?: number;
}

export class MpvVideoController {
  private proc: ChildProcess | null = null;
  private sockPath = `/tmp/freeeagle-mpv-video-${process.pid}.sock`;

  public async open(filePath: string, title: string, opts: MpvVideoOpenOptions = {}): Promise<void> {
    const mpv = findMpvPath();
    if (!mpv) throw new Error('未检测到 mpv，请先安装 mpv (brew install mpv)');

    this.close();

    const preset = opts.qualityPreset || 'high';
    const args = [
      '--no-config',
      '--force-window=yes',
      '--osc=yes',
      '--osd-bar=yes',
      '--keep-open=yes',
      '--audio-pitch-correction=yes',
      `--title=FreeEagle Cinema - ${title}`,
      `--input-ipc-server=${this.sockPath}`,
      `--audio-device=${opts.audioDevice || 'auto'}`,
      `--audio-exclusive=${opts.exclusive ? 'yes' : 'no'}`,
      `--mute=${opts.muted ? 'yes' : 'no'}`,
      `--volume=${Math.max(0, Math.min(200, Math.round(opts.volume ?? 85)))}`,
    ];

    if (preset === 'high') {
      args.push('--vo=gpu-next', '--hwdec=videotoolbox', '--profile=high-quality', '--deband=yes');
    } else if (preset === 'balanced') {
      args.push('--vo=gpu-next', '--hwdec=videotoolbox');
    } else {
      args.push('--hwdec=videotoolbox');
    }

    if (opts.hdrToneMapping !== false) {
      args.push('--tone-mapping=bt.2446a', '--target-colorspace-hint=yes');
    }

    args.push(filePath);

    const child = spawn(mpv, args, { stdio: 'ignore' });
    this.proc = child;
    child.on('exit', () => {
      if (this.proc === child) {
        this.proc = null;
        this.cleanupSocketFile();
      }
    });
  }

  public close() {
    if (this.proc) {
      try {
        this.proc.kill('SIGTERM');
      } catch {}
      this.proc = null;
    }
    this.cleanupSocketFile();
  }

  private cleanupSocketFile() {
    try {
      if (fs.existsSync(this.sockPath)) fs.unlinkSync(this.sockPath);
    } catch {
      // ignore
    }
  }

  public dispose() {
    this.close();
  }
}
