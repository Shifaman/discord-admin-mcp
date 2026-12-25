import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { announce } from '../src/welcome.js';

const settings = JSON.parse(fs.readFileSync(new URL('../welcome.example.json', import.meta.url), 'utf8'));
const MAIN = '100000000000000001';
const member = (over = {}, guildId = MAIN) => {
  const sent = [];
  return {
    sent, id: '42', user: { bot: false, username: 'x' }, displayAvatarURL: () => 'https://cdn.example/a.png',
    guild: { id: guildId, name: 'G', memberCount: 4, channels: { fetch: async (id) => ({ send: (m) => sent.push({ id, ...m }) }) } }, ...over,
  };
};

test('every configured message is sent to its own channel, fully filled in', async () => {
  for (const [guildId, kinds] of Object.entries(settings)) {
    for (const kind of ['welcome', 'goodbye'].filter((k) => kinds[k])) {
      const m = member({}, guildId);
      assert.equal(await announce(kind, m, settings), true);
      assert.equal(m.sent[0].id, kinds[kind].channel_id);
      assert.deepEqual(m.sent[0].allowedMentions, { parse: [], users: ['42'] });
      assert.doesNotMatch(JSON.stringify(m.sent[0]), /\{(mention|user|server|count)\}/);
    }
  }
});

test('goodbye escapes the name', async () => {
  const m = member({ user: { bot: false, username: 'x', globalName: '**a** https://evil.test' } });
  await announce('goodbye', m, settings);
  assert.doesNotMatch(m.sent[0].embeds[0].description, /https:|\*\*\*\*a/);
});

test('ignores bots, unknown servers and unconfigured kinds', async () => {
  assert.equal(await announce('welcome', member({ user: { bot: true } }), settings), false);
  assert.equal(await announce('welcome', member({}, 'other'), settings), false);
  assert.equal(await announce('goodbye', member({}, '100000000000000002'), settings), false);
});
