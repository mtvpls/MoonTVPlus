/* eslint-env jest */
import { requestMusicPlay } from './playback';
import { createMusicPlayback } from './player';

jest.mock('./playback', () => ({ requestMusicPlay: jest.fn() }));

async function load(play, proxy = false) {
  requestMusicPlay.mockResolvedValueOnce({ play });
  const audio = document.createElement('audio');
  audio.pause = jest.fn();
  const assigned = jest.fn();
  let src = '';
  // Capture the mode at load time without making any media requests.
  Object.defineProperty(audio, 'src', {
    get: () => src,
    set(url) {
      assigned(url, audio.crossOrigin);
      src = url;
    },
  });
  const onUrl = jest.fn();
  const onError = jest.fn();
  const playback = createMusicPlayback(audio, {
    song: { source: 'wy', songId: 'wy_1', name: 'Test', artist: 'Test' },
    quality: '320k',
    playing: false,
    position: 0,
    proxy,
    onUrl,
    onError,
  });
  await playback.start();
  playback.dispose();
  expect(onError).not.toHaveBeenCalled();
  expect(assigned).toHaveBeenCalledTimes(1);
  expect(onUrl).toHaveBeenCalledWith(src, play.source);
  return assigned.mock.calls[0];
}

it('sets anonymous CORS before loading the direct URL and preserves its signature', async () => {
  const path = 'm7.music.126.net/a%20b/test.mp3?sig=a%2Bb%3D&n=1';
  const result = await load({
    source: 'wy',
    url: '/unused',
    directUrl: 'http://' + path,
  });
  expect(result).toEqual(['https://' + path, 'anonymous']);
});

it.each([
  'https://m7.music.126.net/test.flac',
  'http://m7.music.126.net.example.org/test.mp3',
  'https://example.org/?next=http://m7.music.126.net/test.mp3',
])('leaves the direct URL unchanged for %s', async (url) => {
  expect(await load({ source: 'wy', url })).toEqual([url, 'anonymous']);
});

it('keeps the existing load mode for proxied playback', async () => {
  const url = '/api/music/v2/stream?source=wy&songId=wy_1';
  const initialMode = document.createElement('audio').crossOrigin;
  expect(await load({ source: 'wy', url }, true)).toEqual([url, initialMode]);
});
