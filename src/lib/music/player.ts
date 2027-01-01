import type { MusicSource } from '@/lib/music-v2';

import { type MusicPlayData, type PlaybackSong, requestMusicPlay } from './playback';

type PlaybackPosition = number | (() => number);

type PlaybackOptions = {
  song: PlaybackSong;
  quality: string;
  proxy?: boolean;
  position: PlaybackPosition;
  playing: boolean;
  onUrl?: (url: string, source: MusicSource) => void;
  onMetadata?: (metadata: MusicPlayData) => void;
  onPlayingChange?: (playing: boolean) => void;
  onResolving?: (resolving: boolean) => void;
  onAutoplayBlocked?: () => void;
  onError: (message: string) => void;
};

function readPosition(position: PlaybackPosition) {
  const seconds = typeof position === 'function' ? position() : position;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

export function createMusicPlayback(audio: HTMLAudioElement, options: PlaybackOptions) {
  const { song, quality, proxy } = options;
  const controller = new AbortController();
  const { signal } = controller;
  let wantsPlay = options.playing;
  let resolving = false;
  let failed = false;
  let mediaUrl = '';
  let mediaVersion = 0;
  let pendingPosition: PlaybackPosition | undefined = options.position;
  let lastPosition = readPosition(options.position);

  function ownsAudio() {
    return !signal.aborted && mediaUrl !== '' && audio.src === mediaUrl;
  }

  function getPosition() {
    if (pendingPosition !== undefined) return readPosition(pendingPosition);
    return ownsAudio() && audio.readyState >= 1 && !audio.error ? audio.currentTime : lastPosition;
  }

  function seek(position: PlaybackPosition, tolerance = 0) {
    if (!ownsAudio() || resolving || audio.readyState < 1 || audio.error) {
      pendingPosition = position;
      return;
    }

    pendingPosition = undefined;
    const seconds = readPosition(position);
    const max = Number.isFinite(audio.duration) && audio.duration > 0
      ? Math.max(0, audio.duration - 0.25)
      : seconds;
    const nextTime = Math.min(seconds, max);
    if (Math.abs(audio.currentTime - nextTime) > tolerance) audio.currentTime = nextTime;
    lastPosition = audio.currentTime;
  }

  function setPlaying(playing: boolean) {
    if (signal.aborted) return;
    wantsPlay = playing && !failed;
    options.onPlayingChange?.(wantsPlay);
    if (wantsPlay) void playMedia();
    else audio.pause();
  }

  function fail(message: string) {
    if (signal.aborted || failed) return;
    failed = true;
    setPlaying(false);
    options.onError(message);
  }

  function setResolving(value: boolean) {
    resolving = value;
    options.onResolving?.(value);
  }

  async function playMedia() {
    if (!ownsAudio() || resolving || !wantsPlay || failed || !audio.paused) return;
    const version = mediaVersion;
    try {
      await audio.play();
    } catch (error) {
      if (!ownsAudio() || version !== mediaVersion || !wantsPlay || resolving || failed) return;
      const name = (error as Error).name;
      if (name === 'AbortError') return;
      if (name === 'NotAllowedError') {
        setPlaying(false);
        if (options.onAutoplayBlocked) options.onAutoplayBlocked();
        else options.onError('浏览器阻止了自动播放，请点击播放');
        return;
      }
      fail('音频播放失败');
    }
  }

  async function start() {
    if (signal.aborted) return;
    options.onPlayingChange?.(wantsPlay);
    audio.pause();
    setResolving(true);

    try {
      const data = await requestMusicPlay(song, quality, { proxy, signal });
      if (signal.aborted) return;
      const { play } = data;
      const target = play?.directUrl ?? play?.url;
      if (!play || !target) throw new Error('获取播放地址失败');

      let url = target;
      if (!proxy) {
        // Both players use Web Audio. Without CORS, a cross-origin media
        // element can advance normally while its source node outputs silence.
        if (audio.crossOrigin !== 'anonymous') audio.crossOrigin = 'anonymous';

        // LX can return HTTP after a redirect. Only upgrade verified NetEase
        // media hosts, leaving signed paths, query strings and other CDNs intact.
        if (/^http:\/\/(?:[a-z0-9-]+\.)+music\.126\.net\//i.test(target)) {
          url = target.replace(/^http:/i, 'https:');
        }
      }

      mediaVersion += 1;
      audio.src = url;
      mediaUrl = audio.src;
      options.onUrl?.(url, play.source);
      options.onMetadata?.(data);
      setResolving(false);
      void playMedia();
    } catch (error) {
      if (signal.aborted) return;
      setResolving(false);
      fail((error as Error).message || '获取播放地址失败');
    }
  }

  audio.addEventListener('error', () => {
    if (ownsAudio() && audio.error && audio.error.code !== 1) fail('音频加载失败');
  }, { signal });
  audio.addEventListener('loadedmetadata', () => {
    if (!ownsAudio() || resolving) return;
    if (pendingPosition !== undefined) seek(pendingPosition);
    void playMedia();
  }, { signal });
  audio.addEventListener('timeupdate', () => {
    if (ownsAudio() && !audio.error && audio.readyState >= 1 && pendingPosition === undefined) {
      lastPosition = audio.currentTime;
    }
  }, { signal });

  return {
    signal,
    start,
    seek,
    setPlaying,
    getPosition,
    get failed() { return failed; },
    dispose: () => controller.abort(),
  };
}
