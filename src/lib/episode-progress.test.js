import {
  getEpisodeResumeTime,
  loadLocalEpisodeProgress,
  loadLocalEpisodeProgressRecord,
  saveLocalEpisodeProgress,
} from './episode-progress';

describe('episode replay', () => {
  it('keeps completed history, and resumes new progress after a rewatch', () => {
    saveLocalEpisodeProgress('show', 0, 42.8, 42.8);
    expect(loadLocalEpisodeProgress('show', 0)).toBeNull();
    expect(loadLocalEpisodeProgressRecord('show', 0).playTime).toBe(42);
    saveLocalEpisodeProgress('show', 0, 15.5, 42.8);
    expect(loadLocalEpisodeProgress('show', 0)).toBe(15);
  });

  it('recognizes old end positions with whole-second precision', () => {
    expect(getEpisodeResumeTime(42, 42.8)).toBeNull();
    expect(getEpisodeResumeTime(43, 42)).toBeNull();
    expect(getEpisodeResumeTime(41, 42.8)).toBe(41);
    expect(getEpisodeResumeTime(15, 0)).toBe(15);
  });

  it('restarts records inside a configured outro and preserves positions before it', () => {
    expect(getEpisodeResumeTime(35, 42.8, -8)).toBeNull();
    expect(getEpisodeResumeTime(30, 42.8, -8)).toBe(30);
    expect(getEpisodeResumeTime(35, 42.8)).toBe(35);
  });
});
