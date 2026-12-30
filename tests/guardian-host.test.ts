import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

// st-guardian is a standalone CommonJS service, so load its helpers the way it does.
const require = createRequire(import.meta.url);
const { parseHost, isLocalHost, appUrl } = require('../st-guardian/host.js');

describe('st-guardian host: parseHost', () => {
  it('trims, lowercases and strips the brackets from an IPv6 literal', () => {
    expect(parseHost('127.0.0.1')).toBe('127.0.0.1');
    expect(parseHost('LOCALHOST')).toBe('localhost');
    expect(parseHost(' localhost ')).toBe('localhost');
    expect(parseHost('App-Server.Example.COM')).toBe('app-server.example.com');
    expect(parseHost('sprout_track')).toBe('sprout_track');
    expect(parseHost('[::1]')).toBe('::1');
    expect(parseHost(' [FE80::1] ')).toBe('fe80::1');
  });

  it('writes every IPv6 spelling the same way', () => {
    expect(parseHost('0:0:0:0:0:0:0:1')).toBe('::1');
    expect(parseHost('::ffff:127.0.0.1')).toBe('::ffff:7f00:1');
    expect(parseHost('2001:DB8::0:1')).toBe('2001:db8::1');
  });

  it.each([
    ['empty', ''],
    ['only whitespace', '   '],
    ['inner whitespace', 'app server'],
    ['a scheme', 'http://10.0.0.5'],
    ['a path', '10.0.0.5/app'],
    ['a port', '10.0.0.5:3000'],
    ['a hostname with a port', 'localhost:3000'],
    ['a bracketed IPv6 with a port', '[::1]:3000'],
    ['quotes', '"10.0.0.5"'],
    ['single quotes', "'localhost'"],
    ['doubled brackets', '[[::1]]'],
    ['an unclosed bracket', '[::1'],
    ['brackets around a non-IPv6 host', '[localhost]'],
    ['an IPv6 zone id', 'fe80::1%eth0'],
    ['an octet out of range', '256.0.0.1'],
    ['a shorthand IPv4 the URL parser would expand', '127.1'],
    ['a decimal IPv4', '2130706433'],
    ['a hex IPv4', '0x7f000001'],
    ['a leading hyphen', '-host'],
    ['a trailing dot', 'localhost.'],
    ['userinfo', 'user@host'],
    ['shell or unit-file metacharacters', 'host;rm -rf'],
    ['malformed IPv6', ':::1'],
  ])('rejects %s', (_label, raw) => {
    expect(parseHost(raw)).toBeNull();
  });

  it('rejects a missing value', () => {
    expect(parseHost(undefined)).toBeNull();
    expect(parseHost(null)).toBeNull();
  });
});

describe('st-guardian host: isLocalHost', () => {
  const local = (raw: string) => isLocalHost(parseHost(raw));

  it.each([
    'localhost',
    'LOCALHOST',
    ' localhost ',
    '127.0.0.1',
    '127.0.0.2',
    '127.255.255.254',
    '::1',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    '::ffff:127.0.0.1',
    '::ffff:127.9.8.7',
    '::ffff:7f00:1',
    '0.0.0.0',
    '::',
    '[::]',
  ])('treats %s as this machine', (raw) => {
    expect(local(raw)).toBe(true);
  });

  it.each([
    '10.0.0.5',
    '192.168.1.20',
    '128.0.0.1',
    '1.127.0.0',
    'app-server',
    'localhost.example.com',
    'fe80::1',
    '::2',
    '::ffff:10.0.0.5',
    '2001:db8::7f00:1',
  ])('treats %s as remote', (raw) => {
    expect(local(raw)).toBe(false);
  });
});

describe('st-guardian host: appUrl', () => {
  it('leaves hostnames and IPv4 addresses bare', () => {
    expect(appUrl(parseHost('127.0.0.1'), 3000)).toBe('http://127.0.0.1:3000');
    expect(appUrl(parseHost('App-Server'), 3001)).toBe('http://app-server:3001');
  });

  it('brackets IPv6 exactly once, however it was written', () => {
    expect(appUrl(parseHost('::1'), 3000)).toBe('http://[::1]:3000');
    expect(appUrl(parseHost('[::1]'), 3000)).toBe('http://[::1]:3000');
    expect(appUrl(parseHost('2001:db8::1'), 3000)).toBe('http://[2001:db8::1]:3000');
  });

  it('always builds a URL that parses', () => {
    for (const raw of ['localhost', '10.0.0.5', '[::1]', '::ffff:127.0.0.1', 'fe80::1']) {
      const url = new URL(appUrl(parseHost(raw), 3000));
      expect(url.port).toBe('3000');
    }
  });
});
