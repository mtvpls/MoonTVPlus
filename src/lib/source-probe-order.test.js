import {
  compareProbeResults,
  rankSourceCards,
  sourceProbeKey,
} from './source-probe-order';

test('sorts incremental results by status, bandwidth and latency without treating missing bandwidth as a failure', () => {
  const fast = { loadSpeed: '1 MB/s', pingTime: 300 };
  const slow = { loadSpeed: '950 KB/s', pingTime: 20 };
  const latency = { loadSpeed: '未知', pingTime: 70 };
  const noRate = { ...latency, pingTime: 80 };
  const failed = { ...latency, hasError: true };
  const unsupported = { ...failed, unsupported: true };
  const order = [failed, slow, null, unsupported, latency, fast, noRate];
  expect(order.sort(compareProbeResults)).toEqual([
    fast,
    slow,
    latency,
    noRate,
    null,
    unsupported,
    failed,
  ]);
});

test('ranks TVBox cards and lines together and keeps the current playback selection intact', () => {
  const lines = ['slow', 'fast'].map((name) => ({
    name,
    episodes: [name],
    episodes_titles: ['正片'],
  }));
  const bridge = {
    source: 'tvbox:bridge',
    id: 'abc',
    activeLine: 'slow',
    lines,
    episodes: ['slow'],
  };
  const current = { ...bridge, source: 'tvbox:current' };
  const other = { ...bridge, source: 'single', id: 'abc', lines: undefined };
  const results = new Map([
    ['single-abc', { hasError: true }],
    ['tvbox:bridge-abc#slow', { hasError: true }],
    ['tvbox:bridge-abc#fast', { loadSpeed: '未知', pingTime: 80 }],
    ['tvbox:current-abc#fast', { loadSpeed: '1 MB/s', pingTime: 40 }],
  ]);
  const rows = rankSourceCards(
    [other, bridge, current],
    results,
    current.source,
    current.id
  );
  expect(rows.map((r) => r.source)).toEqual([
    current.source,
    bridge.source,
    other.source,
  ]);
  expect(rows[0].activeLine).toBe('slow');
  expect(rows[1].activeLine).toBe('fast');
  expect(rows[1].episodes).toEqual(['fast']);
  expect(sourceProbeKey(rows[1])).toBe('tvbox:bridge-abc#fast');
  expect(rows[1].lines.map((l) => l.name)).toEqual(['fast', 'slow']);
  expect(bridge.lines.map((l) => l.name)).toEqual(['slow', 'fast']);
});
