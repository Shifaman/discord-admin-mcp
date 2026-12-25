import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerMcp } from '../setup.js';
import { BACKUP_DIR } from '../src/config.js';
import { Discord, outranks } from '../src/discord.js';
import { mergeOverwrite, toBits, toNames } from '../src/perms.js';
import { createServer } from '../src/server.js';
import { BOT, GUILD, OTHER_CHANNEL, startFake } from './fake-discord.js';

let fake, client, before;
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { error: !!r.isError, text: r.content[0].text };
};
const ok = async (name, args) => {
  const r = await call(name, args);
  assert.equal(r.error, false, r.text);
  return r.text.startsWith('{') || r.text.startsWith('[') ? JSON.parse(r.text) : r.text;
};
const listBackups = () => (fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR) : []);

beforeEach(async () => {
  before = listBackups();
  fake = await startFake();
  const d = new Discord({ token: 'x', guildId: GUILD, api: fake.api });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '1' });
  await Promise.all([createServer(() => d).connect(a), client.connect(b)]);
});
afterEach(async () => {
  await client.close();
  fake.close();
  for (const f of listBackups()) if (!before.includes(f)) fs.rmSync(path.join(BACKUP_DIR, f));
});

const PLAN = {
  roles: [{ name: 'Admin', permissions: ['Administrator'], color: '#ff0000' }, { name: 'Modo', permissions: ['KICK_MEMBERS'] }, { name: 'Membre' }],
  categories: [{
    name: 'Staff',
    permissions: [{ target: '@everyone', deny: ['ViewChannel'] }, { target: 'Modo', allow: ['ViewChannel'] }],
    channels: [{ name: 'staff chat', topic: 'x' }, { name: 'Vocal Staff', type: 'voice', permissions: [{ target: 'Modo', allow: ['Connect'] }] }],
  }],
};

test('permission helpers', () => {
  assert.equal(toBits(['view_channel', 'SendMessages']), 1024n | 2048n);
  assert.throws(() => toBits(['Nope']), /inconnue/);
  assert.deepEqual(toNames('8'), ['Administrator']);
  assert.deepEqual(mergeOverwrite({ allow: '1024', deny: '2048' }, { allow: ['SendMessages'] }), { allow: '3072', deny: '0' });
  assert.throws(() => mergeOverwrite(null, { allow: ['Speak'], deny: ['Speak'] }), /à la fois/);
});

test('overview', async () => {
  const o = await ok('server_overview');
  assert.equal(o.categories[0].salons.length, 1);
  assert.match(o.roles[0], /Patron.*hors de portée/);
});

test('plan: simulation writes nothing, apply creates, rerun is a no-op', async () => {
  const sim = await ok('server_apply', { blueprint: PLAN });
  assert.equal(sim.simulation, true);
  assert.equal(fake.s.writes.length, 0);

  const real = await ok('server_apply', { blueprint: PLAN, dry_run: false });
  assert.deepEqual(real.actions, sim.actions);
  assert.deepEqual(real.deja_present, ['rôle Membre']);
  assert.ok(fs.existsSync(real.sauvegarde));

  const role = (n) => fake.s.roles.find((r) => r.name === n);
  assert.ok(outranks(role('Admin'), role('Modo')));
  assert.ok(role('Admin').position < 5, 'stays below the bot');
  const cat = fake.s.channels.find((c) => c.name === 'Staff');
  const voice = fake.s.channels.find((c) => c.name === 'Vocal Staff');
  assert.equal(voice.parent_id, cat.id);
  assert.equal(voice.type, 2);
  const ow = Object.fromEntries(voice.permission_overwrites.map((o) => [o.id, o]));
  assert.equal(ow[GUILD].deny, '1024', 'inherited from the category');
  assert.equal(ow[role('Modo').id].allow, String(1024n | (1n << 20n)), 'category and own rules merged');

  const n = fake.s.writes.length;
  const again = await ok('server_apply', { blueprint: PLAN, dry_run: false });
  assert.deepEqual(again.actions, []);
  assert.equal(fake.s.writes.length, n);
});

test('plan: invalid plan is refused before any write; failure resumes', async () => {
  const bad = structuredClone(PLAN);
  bad.categories[0].permissions[1].target = 'Fantôme';
  bad.roles[0].permissions = ['Bidon'];
  const r = await call('server_apply', { blueprint: bad, dry_run: false });
  assert.ok(r.error);
  assert.match(r.text, /Fantôme/);
  assert.match(r.text, /Bidon/);
  assert.equal(fake.s.writes.length, 0);

  fake.s.fail = (p, body) => body?.name === 'Vocal Staff';
  const f = await call('server_apply', { blueprint: PLAN, dry_run: false });
  assert.ok(f.error);
  assert.match(f.text, /Arrêt à l’étape.*Vocal Staff[\s\S]*Déjà fait[\s\S]*au-dessus/);
  fake.s.fail = null;
  assert.deepEqual((await ok('server_apply', { blueprint: PLAN, dry_run: false })).actions, ['créer salon Staff/Vocal Staff [voice]']);
});

test('new roles tied with the bot (real Discord behaviour)', async () => {
  fake.s.roles = fake.s.roles.filter((r) => r.name === '@everyone' || r.name === 'Bot');
  fake.s.roles[1].position = 1;
  await ok('server_apply', { blueprint: PLAN, dry_run: false });
  assert.ok(!fake.s.writes.some((w) => w.method === 'PATCH' && w.path.endsWith('/roles')), 'already in order: nothing sent');
  await ok('role_reorder', { roles: ['Membre', 'Modo', 'Admin'] });
  const order = fake.s.roles.toSorted((a, b) => b.position - a.position).map((r) => r.name);
  assert.deepEqual(order, ['Bot', 'Membre', 'Modo', 'Admin', '@everyone']);
});

test('export then reapply changes nothing', async () => {
  const e = await ok('server_export', { include_content: true });
  const r = await ok('server_apply', { backup_file: path.basename(e.fichier) });
  assert.deepEqual(r.actions, []);
  assert.ok((await call('server_apply', { backup_file: '../.env' })).error);
});

test('delete needs confirm', async () => {
  const p = await ok('channel_delete', { channels: ['general'] });
  assert.equal(p.rien_na_ete_modifie, true);
  assert.equal(fake.s.writes.length, 0);
  await ok('channel_delete', { channels: ['general'], confirm: true });
  assert.equal(fake.s.channels.length, 1);
});

test('permissions_set merges and can cover a category', async () => {
  await ok('permissions_set', { channels: ['Accueil'], include_children: true, permissions: [{ target: '@everyone', deny: ['ViewChannel'] }] });
  assert.equal(fake.s.channels[0].permission_overwrites[0].deny, String(2048 | 1024));
  assert.equal(fake.s.channels[1].permission_overwrites[0].deny, '1024');
});

test('member roles by nickname, role hierarchy error', async () => {
  await ok('member_roles', { members: ['Al'], add: ['Membre'] });
  assert.equal(fake.s.writes.at(-1).path, `/guilds/${GUILD}/members/100000000000000003/roles/100000000000000010`);
  assert.match((await call('role_reorder', { roles: ['Patron', 'Membre'] })).text, /au-dessus/);
});

test('messages do not ping by default; delete confirms exact ids', async () => {
  await ok('message_send', { channel: '#general', content: '@everyone salut' });
  assert.deepEqual(fake.s.writes.at(-1).body.allowed_mentions, { parse: [] });
  const recent = [0n, 1n, 2n].map((i) => String((BigInt(Date.now() - 1420070400000) << 22n) + i));
  const old = '100000000000000500';
  fake.s.messages = [...recent, old].map((id) => ({ id, content: 'x', author: { id: '1', username: 'bob' } }));
  const p = await ok('message_delete', { channel: 'general', last: 10, author: 'bob' });
  assert.equal(p.message_ids.length, 4);
  assert.ok((await call('message_delete', { channel: 'general', last: 10, confirm: true })).error);
  await ok('message_delete', { channel: 'general', message_ids: p.message_ids, confirm: true });
  assert.deepEqual(fake.s.writes.at(-2).body.messages, recent);
  assert.ok(fake.s.writes.at(-1).path.endsWith(old));
});

test('raw requests stay inside the guild and secrets are masked', async () => {
  for (const p of ['/guilds/999999999999999999/channels', `/channels/${OTHER_CHANNEL}/messages`, `/guilds/${GUILD}/../../users/@me`, '/users/@me', `/guilds/${GUILD}?x=1`]) {
    assert.ok((await call('discord_request', { method: 'GET', path: p })).error, p);
  }
  assert.ok((await call('discord_request', { method: 'DELETE', path: '/guilds/{guild}', confirm: true })).error);
  const hooks = await call('discord_request', { method: 'GET', path: '/guilds/{guild}/webhooks' });
  assert.equal(hooks.error, false);
  assert.doesNotMatch(hooks.text, /SECRET/);
  assert.equal((await ok('discord_request', { method: 'POST', path: '/guilds/{guild}/x', body: {} })).rien_na_ete_modifie, true);
  assert.equal(fake.s.writes.length, 0);
});

test('bot invite link', async () => {
  const link = new URL(await ok('bot_invite_link', { application_id: BOT, permissions: ['SendMessages'] }));
  assert.equal(link.searchParams.get('permissions'), '2048');
  assert.equal(link.searchParams.get('guild_id'), GUILD);
});

test('registerMcp keeps the rest of the config', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'));
  const f = path.join(dir, 'c.json');
  fs.writeFileSync(f, JSON.stringify({ a: 1, mcpServers: { x: { command: 'y' } } }));
  registerMcp(f, { command: 'node' });
  const c = JSON.parse(fs.readFileSync(f));
  assert.equal(c.a, 1);
  assert.deepEqual(Object.keys(c.mcpServers), ['x', 'discord-admin']);
  assert.equal(fs.readdirSync(dir).length, 2);
  fs.rmSync(dir, { recursive: true });
});
