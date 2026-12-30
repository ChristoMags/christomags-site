import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blockedHost, blockedUrl, rules } from '../lib/adblock.js';

test('EasyList blocks well-known ad servers and leaves normal sites alone', { skip: !fs.existsSync(new URL('../vendor/easylist/easylist.txt', import.meta.url)) && 'no easylist.txt' }, () => {
  assert.ok(rules() > 10000);
  assert.equal(blockedHost('doubleclick.net'), true);
  assert.equal(blockedHost('ads.doubleclick.net'), true, 'subdomains too');
  assert.equal(blockedUrl('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'), true);
  for (const h of ['example.com', 'google.com', 'youtube.com', 'wikipedia.org']) assert.equal(blockedHost(h), false, h);
  assert.equal(blockedUrl('https://example.com/ads'), false);
  assert.equal(blockedUrl('not a url'), false);
});
