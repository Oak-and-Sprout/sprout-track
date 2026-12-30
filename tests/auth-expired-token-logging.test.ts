import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, type MockInstance } from 'vitest';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';

vi.mock('@/app/api/db', () => ({ default: {} }));
vi.mock('@/app/api/utils/api-logger', () => ({ logApiCall: vi.fn(), getClientInfo: vi.fn(() => ({})) }));

import { getAuthenticatedUser } from '@/app/api/utils/auth';

const SECRET = 'test-secret-for-expired-token-logging';

function requestWith(token: string) {
  return new NextRequest('http://localhost/api/test', { headers: { Authorization: `Bearer ${token}` } });
}

// Expired access tokens are routine: the client refreshes them. They used to be logged
// with console.error and a full stack trace, dozens of times a day on a quiet server.
describe('getAuthenticatedUser logging for rejected tokens', () => {
  let error: MockInstance<typeof console.error>;

  beforeAll(() => {
    process.env.JWT_SECRET = SECRET;
  });

  beforeEach(() => {
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => error.mockRestore());

  it('rejects an expired token without logging an error', async () => {
    const token = jwt.sign({ id: 'c1', exp: Math.floor(Date.now() / 1000) - 60 }, SECRET);
    const result = await getAuthenticatedUser(requestWith(token));
    expect(result.authenticated).toBe(false);
    expect(result.error).toBe('Invalid or expired token');
    expect(error).not.toHaveBeenCalled();
  });

  it('still logs a token with a bad signature', async () => {
    const token = jwt.sign({ id: 'c1' }, 'some-other-secret', { expiresIn: 60 });
    const result = await getAuthenticatedUser(requestWith(token));
    expect(result.authenticated).toBe(false);
    expect(error).toHaveBeenCalledWith('JWT verification error:', expect.any(jwt.JsonWebTokenError));
  });
});
