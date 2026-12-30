import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPin,
  hasAdvisorContactInfo,
  isLegacyPinHash,
  isSafeHttpOrRelativeUrl,
  sanitizeAdvisorContact,
  sanitizeBaseUrl,
  sanitizeSuiteUrl,
  verifyPin,
} from './appSettings';

test('URL sanitizers allow safe HTTP/HTTPS/relative paths and block dangerous schemes', () => {
  assert.equal(isSafeHttpOrRelativeUrl('https://mdsuite.example.com/app'), true);
  assert.equal(isSafeHttpOrRelativeUrl('http://localhost:3000'), true);
  assert.equal(isSafeHttpOrRelativeUrl('./catalog-data/'), true);
  assert.equal(isSafeHttpOrRelativeUrl('/catalog-data/'), true);

  assert.equal(isSafeHttpOrRelativeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpOrRelativeUrl('JAVASCRIPT:void(0)'), false);
  assert.equal(isSafeHttpOrRelativeUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpOrRelativeUrl('//evil.example.com/phish'), false);

  assert.equal(sanitizeSuiteUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSuiteUrl('https://mdsuite.example.com'), 'https://mdsuite.example.com');
  assert.equal(sanitizeBaseUrl('javascript:alert(1)'), './catalog-data/');
  assert.equal(sanitizeBaseUrl('https://r2.md.mx/cat/'), 'https://r2.md.mx/cat/');
});

test('PBKDF2 PIN hashing produces salted unique hashes and verifies correctly', async () => {
  const h1 = await hashPin('1234');
  const h2 = await hashPin('1234');
  assert.ok(h1.startsWith('pbkdf2$'));
  assert.notEqual(h1, h2, 'random salt should produce unique hashes for the same PIN');
  assert.equal(isLegacyPinHash(h1), false);

  assert.equal(await verifyPin('1234', h1), true);
  assert.equal(await verifyPin('9999', h1), false);
  assert.equal(await verifyPin('', h1), false);
});

test('verifyPin remains backward-compatible with legacy SHA-256 hashes', async () => {
  const data = new TextEncoder().encode('md_catalogos::4321');
  const digest = await crypto.subtle.digest('SHA-256', data);
  const legacyHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  assert.equal(isLegacyPinHash(legacyHex), true);
  assert.equal(await verifyPin('4321', legacyHex), true);
  assert.equal(await verifyPin('1111', legacyHex), false);
});

test('sanitizeAdvisorContact strips control characters and respects enabled flag', () => {
  const adv = sanitizeAdvisorContact({
    enabled: true,
    name: '  Carlos \u0000Mendoza  ',
    role: 'Asesor Técnico',
    phone: '55 1234 5678',
    email: 'carlos@md.mx',
    branch: 'CDMX',
  });
  assert.equal(adv.name, 'Carlos Mendoza');
  assert.equal(hasAdvisorContactInfo(adv), true);
  assert.equal(hasAdvisorContactInfo({...adv, enabled: false}), false);
  assert.equal(
    hasAdvisorContactInfo({enabled: true, name: '', role: '', phone: '', email: '', branch: ''}),
    false,
  );
});
