// Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivate, isVisitorHeader, siteAddresses, fromOwnPage } from '../lib/guard.js';

test('local addresses are blocked in every spelling', () => {
  const urls = ['127.0.0.1', '127.1', '2130706433', '0.0.0.0', '10.1.2.3', '100.64.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1',
    '[::1]', '[::]', '[::ffff:127.0.0.1]', '[::ffff:192.168.1.1]', '[0:0:0:0:0:ffff:a00:1]', '[::127.0.0.1]', '[64:ff9b::7f00:1]', '[2002:c0a8:101::]', '[fc00::1]', '[fd12::1]', '[fe90::1]', '[ff02::1]'];
  for (const h of urls) assert.equal(isPrivate(new URL(`http://${h}/`).hostname.replace(/^\[|\]$/g, '')), true, h);
});

test('public addresses are allowed', () => {
  for (const ip of ['1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPrivate(ip), false, ip);
});

test('headers about the visitor are not forwarded', () => {
  for (const h of ['cf-connecting-ip', 'cf-ipcountry', 'cf-visitor', 'cdn-loop', 'x-forwarded-for', 'x-forwarded-proto', 'x-real-ip', 'true-client-ip', 'forwarded', 'via']) assert.equal(isVisitorHeader(h), true, h);
  for (const h of ['accept', 'user-agent', 'range', 'content-type', 'x-requested-with', 'authorization']) assert.equal(isVisitorHeader(h), false, h);
});

test('only this site\'s own pages may send changes', () => {
  const host = 'example.com';
  assert.equal(fromOwnPage({ host, 'sec-fetch-site': 'same-origin' }), true);
  assert.equal(fromOwnPage({ host, origin: 'https://example.com' }), true);
  assert.equal(fromOwnPage({ host, 'sec-fetch-site': 'same-site', origin: 'https://p.example.com' }), false);
  assert.equal(fromOwnPage({ host, origin: 'https://p.example.com' }), false);
  assert.equal(fromOwnPage({ host, origin: 'null' }), false);
  assert.equal(fromOwnPage({ host }), false);
});

test('the second address must be set up properly', () => {
  assert.equal(siteAddresses({}), null);
  assert.equal(siteAddresses({ publicUrl: 'https://example.com', contentUrl: 'https://p.example.com' }).contentHost, 'p.example.com');
  assert.throws(() => siteAddresses({ contentUrl: 'https://p.example.com' }));
  assert.throws(() => siteAddresses({ publicUrl: 'https://example.com', contentUrl: 'https://example.com/p' }));
});
