import { describe, expect, it } from 'vitest';
import { parseAllowedOrigins, parseTrustProxy } from '../src/config.js';

describe('parseAllowedOrigins', () => {
  it('returns an empty list when APP_ORIGIN is not set', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins('  ')).toEqual([]);
  });

  it('parses a comma-separated list and normalizes each origin', () => {
    expect(
      parseAllowedOrigins('https://app.example.com/, http://localhost:3000'),
    ).toEqual(['https://app.example.com', 'http://localhost:3000']);
  });

  it('rejects values that are not plain http or https origins', () => {
    expect(() => parseAllowedOrigins('not a url')).toThrow(/invalid origin/);
    expect(() => parseAllowedOrigins('https://app.example.com/groups')).toThrow(
      /origins only/,
    );
    expect(() => parseAllowedOrigins('ftp://app.example.com')).toThrow(/origins only/);
    expect(() => parseAllowedOrigins('https://user:pass@app.example.com')).toThrow(
      /origins only/,
    );
  });
});

describe('parseTrustProxy', () => {
  it('trusts no proxy by default', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('  FALSE  ')).toBe(false);
  });

  it('reads a hop count', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy(' 2 ')).toBe(2);
  });

  it('reads named groups and proxy address lists', () => {
    expect(parseTrustProxy('loopback')).toEqual(['loopback']);
    expect(parseTrustProxy('Loopback')).toEqual(['loopback']);
    expect(parseTrustProxy('127.0.0.1, 10.0.0.0/8, ::1')).toEqual([
      '127.0.0.1',
      '10.0.0.0/8',
      '::1',
    ]);
    expect(parseTrustProxy('fd00::/8')).toEqual(['fd00::/8']);
  });

  it('rejects values that would trust every client or are malformed', () => {
    expect(() => parseTrustProxy('true')).toThrow(/invalid entry/);
    expect(() => parseTrustProxy('0')).toThrow(/hop count/);
    expect(() => parseTrustProxy('11')).toThrow(/hop count/);
    expect(() => parseTrustProxy('0.0.0.0/0')).toThrow(/invalid entry/);
    expect(() => parseTrustProxy('::/0')).toThrow(/invalid entry/);
    expect(() => parseTrustProxy('10.0.0.0/33')).toThrow(/invalid entry/);
    expect(() => parseTrustProxy('proxy.local')).toThrow(/invalid entry/);
    expect(() => parseTrustProxy('127.0.0.1,')).toThrow(/invalid entry/);
  });
});
