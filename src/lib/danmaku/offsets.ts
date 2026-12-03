export interface DanmakuOffsets {
  episodes: number;
  seconds: number;
}

const DEFAULT_OFFSETS: DanmakuOffsets = { episodes: 0, seconds: 0 };
const STORAGE_PREFIX = 'danmaku_offsets:';

export function loadDanmakuOffsets(title: string): DanmakuOffsets {
  if (!title || typeof window === 'undefined') return DEFAULT_OFFSETS;

  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + title);
    if (raw) {
      const { episodes, seconds } = JSON.parse(raw) as DanmakuOffsets;
      return {
        episodes: Number.isSafeInteger(episodes) ? episodes : 0,
        seconds: Number.isFinite(seconds) ? seconds : 0,
      };
    }
  } catch (error) {
    console.warn('读取弹幕偏移失败:', error);
  }

  return DEFAULT_OFFSETS;
}

export function saveDanmakuOffsets(
  title: string,
  offsets: DanmakuOffsets
): void {
  if (!title || typeof window === 'undefined') return;

  try {
    const key = STORAGE_PREFIX + title;
    if (offsets.episodes === 0 && offsets.seconds === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(offsets));
    }
  } catch (error) {
    console.warn('保存弹幕偏移失败:', error);
  }
}

export function offsetDanmakuTimes<T extends { time: number }>(
  danmaku: T[],
  seconds: number
): T[] {
  return danmaku.flatMap((comment) => {
    const time = comment.time + seconds;
    // 插件会将 0 视作未指定时间，没有时间的弹幕会在当前进度之后出现。
    return time >= 0 && Number.isFinite(time)
      ? [{ ...comment, time: Math.max(Number.EPSILON, time) }]
      : [];
  });
}
