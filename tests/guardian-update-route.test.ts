import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/app/api/utils/auth', () => ({
  withSysAdminAuth: (handler: unknown) => handler,
}));

import { GET } from '@/app/api/guardian/update/route';

const SUMMARY = { status: 'up', version: '1.6.8', guardianVersion: '1.1.0' };
const json = () => new Response(JSON.stringify(SUMMARY), { headers: { 'Content-Type': 'application/json' } });
const html = () => new Response('<!DOCTYPE html><html></html>', { headers: { 'Content-Type': 'text/html' } });

const fetchMock = vi.fn();
const paths = () => fetchMock.mock.calls.map(([url]) => new URL(url).pathname);

async function call(query = '') {
  const handler = GET as unknown as (req: NextRequest) => Promise<Response>;
  const response = await handler(new NextRequest(`http://localhost/api/guardian/update${query}`));
  return { status: response.status, body: await response.json() };
}

describe('guardian update route: status lookup', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ST_GUARDIAN_KEY', 'test-key');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads the summary from /uptime on guardian 1.1.0', async () => {
    fetchMock.mockImplementation(async () => json());

    expect(await call('?endpoint=status')).toEqual({ status: 200, body: { success: true, data: SUMMARY } });
    expect(paths()).toEqual(['/uptime']);
  });

  it('falls back to /status when a 1.0.0 guardian serves HTML at /uptime', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.endsWith('/uptime') ? html() : json()));

    expect(await call()).toEqual({ status: 200, body: { success: true, data: SUMMARY } });
    expect(paths()).toEqual(['/uptime', '/status']);
  });

  it('answers 503 when neither path returns JSON', async () => {
    fetchMock.mockImplementation(async () => html());

    const result = await call('?endpoint=status');
    expect(result.status).toBe(503);
    expect(result.body.success).toBe(false);
    expect(paths()).toEqual(['/uptime', '/status']);
  });

  it('answers 503 without retrying when guardian is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    const result = await call('?endpoint=status');
    expect(result).toEqual({
      status: 503,
      body: { success: false, error: 'Unable to connect to ST-Guardian service' },
    });
    expect(paths()).toEqual(['/uptime']);
  });

  it('does not fall back for other endpoints', async () => {
    fetchMock.mockImplementation(async () => html());

    expect((await call('?endpoint=version')).status).toBe(503);
    expect(paths()).toEqual(['/version']);
  });
});
