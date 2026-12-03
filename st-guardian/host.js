'use strict';

// Pure ST_APP_HOST handling for st-guardian. Unit tested in tests/guardian-host.test.ts.
// Also run by st-guardian-setup.sh, so it must stay dependency-free.

const net = require('net');

const HOSTNAME_RE = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*$/;
// A last label like this makes the URL parser read the whole host as an IPv4 number
// (127.1, 2130706433, 0x7f000001), which could land somewhere other than where it reads
const NUMERIC_LABEL_RE = /(^|\.)(\d+|0x[0-9a-f]*)$/;

// Trimmed, lowercased host with any IPv6 brackets removed and IPv6 in its canonical
// spelling, or null if the value is not a plausible hostname, IPv4 or IPv6 address.
function parseHost(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  const bracketed = /^\[(.*)\]$/.exec(value);
  const host = bracketed ? bracketed[1] : value;

  if (net.isIPv6(host) && !host.includes('%')) return new URL(`http://[${host}]`).hostname.slice(1, -1);
  if (bracketed || host.length > 253) return null;
  if (net.isIPv4(host)) return host;
  return HOSTNAME_RE.test(host) && !NUMERIC_LABEL_RE.test(host) ? host : null;
}

// Whether a parsed host is this machine: localhost, 127.0.0.0/8, ::1, the IPv4-mapped
// loopback, or the unspecified address (which connects to loopback). The machine's own
// LAN address is deliberately not detected and counts as remote.
function isLocalHost(host) {
  return host === 'localhost' || host === '0.0.0.0' || host === '::' || host === '::1' ||
    (net.isIPv4(host) && host.startsWith('127.')) || /^::ffff:7f[0-9a-f]{2}:/.test(host);
}

function appUrl(host, port) {
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
}

module.exports = { parseHost, isLocalHost, appUrl };

// CLI for st-guardian-setup.sh: prints "<local|remote> <host>", or exits 1 if invalid
if (require.main === module) {
  const host = parseHost(process.argv[2]);
  if (host === null) process.exit(1);
  console.log(`${isLocalHost(host) ? 'local' : 'remote'} ${host}`);
}
