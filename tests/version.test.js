import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD, builtText, compareBuild, latestBuild, versionText } from '../src/version.js';

afterEach(() => vi.unstubAllGlobals());

describe('app version', () => {
  it('shows the commit id with the build date in local time', () => {
    const iso = new Date(2026, 11, 7, 15, 4).toISOString();
    expect(builtText(iso)).toBe('2026-12-07 15:04');
    expect(builtText('nonsense')).toBe('');
    expect(versionText({ id: 'abc1234', built: iso })).toBe('abc1234 · 2026-12-07 15:04');
    expect(versionText()).toContain(BUILD.id);
  });

  it('a different, later build on the server is newer; same id or an older build is not', () => {
    const mine = { id: 'aaa', built: '2026-12-07T05:00:00Z' };
    expect(compareBuild(mine, { id: 'aaa', built: '2026-12-07T05:00:00Z' })).toBe('latest');
    expect(compareBuild(mine, { id: 'bbb', built: '2026-12-07T06:00:00Z' })).toBe('newer');
    expect(compareBuild(mine, { id: 'bbb', built: '2026-12-07T04:00:00Z' })).toBe('latest');
    expect(compareBuild(mine, null)).toBe('unknown');
  });

  it('asks the server without the cache and survives a failure', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ id: 'bbb', built: '2026-12-07T06:00:00Z' }) }));
    vi.stubGlobal('fetch', fetch);
    expect(await latestBuild('/app/')).toMatchObject({ id: 'bbb' });
    expect(fetch.mock.calls[0][0]).toMatch(/^\/app\/version\.json\?t=\d+$/);
    expect(fetch.mock.calls[0][1]).toEqual({ cache: 'no-store' });
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    expect(await latestBuild('/app/')).toBeNull();
  });
});
