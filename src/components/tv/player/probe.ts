import { mediaSourceType, probeMedia, UnsupportedMediaProbeError } from '@/lib/media-probe.client';
import { probeTVBoxBridgePlaybackLines } from '@/lib/tvbox-bridge.client';
import {
  getTVBoxBridgeLines,
  parseTVBoxBridgePlayUrl,
  TVBOX_BRIDGE_MAX_TEST_LINES,
} from '@/lib/tvbox-bridge.shared';
import type { SearchResult } from '@/lib/types';
import { getVideoResolutionFromM3u8, SpeedTestError } from '@/lib/utils';

import { resolveTVEpisodePlayback, TVEpisodePlayback } from './utils';

export { probeMedia as probeTVMedia };

export type TVMediaProbeInfo = Awaited<
  ReturnType<typeof getVideoResolutionFromM3u8>
>;

export type TVSourceProbeResult = {
  item: SearchResult;
  line?: string;
} & (
  | { status: 'ok'; result: TVMediaProbeInfo }
  | { status: 'unsupported' | 'fail'; reason: string }
);

async function withParseTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new SpeedTestError('timeout', '解析播放地址超时')),
          20000
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** 默认线路不可测时继续尝试备用线路，二次解析和直播不计为坏源。 */
export async function probeTVSource(
  item: SearchResult
): Promise<TVSourceProbeResult> {
  const lines = getTVBoxBridgeLines(item);
  const candidates = lines.length
    ? [...lines]
        .filter((line) => line.episodes.length > 0)
        .sort(
          (a, b) =>
            Number(b.name === item.activeLine) -
            Number(a.name === item.activeLine)
        )
        .slice(0, TVBOX_BRIDGE_MAX_TEST_LINES)
        .map((line) => ({
          line,
          url: line.episodes[Math.min(1, line.episodes.length - 1)],
        }))
    : item.episodes?.length
    ? [
        {
          line: undefined,
          url: item.episodes[Math.min(1, item.episodes.length - 1)],
        },
      ]
    : [];
  if (!candidates.length) {
    return { item, status: 'fail', reason: '暂无播放地址' };
  }

  let unsupported: { reason: string; line?: string } | undefined;
  let failure = '媒体检测失败';
  try {
    const bridgeUrls = candidates
      .map(({ url }) => url)
      .filter((url) => parseTVBoxBridgePlayUrl(url));
    const probes = bridgeUrls.length
      ? await withParseTimeout(probeTVBoxBridgePlaybackLines(bridgeUrls))
      : null;

    for (const candidate of candidates) {
      try {
        let playback: TVEpisodePlayback;
        if (parseTVBoxBridgePlayUrl(candidate.url)) {
          const probe = probes?.get(candidate.url);
          if (!probe?.ok) {
            if (probe?.unsupported) {
              unsupported ||= {
                reason: probe.reason || '未能获取媒体测速数据',
                line: candidate.line?.name,
              };
            } else {
              failure = probe?.error || '获取媒体地址失败';
            }
            continue;
          }
          playback = {
            url: probe.url,
            sourceType: mediaSourceType(probe.url, probe.mediaType),
          };
        } else {
          playback = await withParseTimeout(
            resolveTVEpisodePlayback(candidate.url, item.source, item.proxyMode)
          );
        }
        const result = await probeMedia(playback);
        return {
          item: candidate.line
            ? {
                ...item,
                activeLine: candidate.line.name,
                episodes: candidate.line.episodes,
                episodes_titles: candidate.line.episodes_titles,
              }
            : item,
          line: candidate.line?.name,
          status: 'ok',
          result,
        };
      } catch (error) {
        if (error instanceof UnsupportedMediaProbeError) {
          unsupported ||= { reason: error.message, line: candidate.line?.name };
        } else {
          failure =
            error instanceof SpeedTestError && error.type === 'timeout'
              ? '媒体加载超时'
              : error instanceof Error
              ? error.message
              : '媒体检测失败';
        }
      }
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : '桥接解析失败';
  }
  return unsupported
    ? { item, status: 'unsupported', ...unsupported }
    : { item, status: 'fail', reason: failure };
}
