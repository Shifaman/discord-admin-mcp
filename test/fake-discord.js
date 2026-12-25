import http from 'node:http';

export const GUILD = '100000000000000001';
export const BOT = '100000000000000002';
export const OTHER_CHANNEL = '100000000000000099';

/** Small in-memory Discord API: enough state to check what the tools really send. */
export async function startFake() {
  let next = 200000000000000000n;
  const id = () => String(++next);
  const s = {
    writes: [], fail: null,
    roles: [
      { id: GUILD, name: '@everyone', position: 0, permissions: '1024', color: 0, hoist: false, mentionable: false, managed: false },
      { id: '100000000000000010', name: 'Membre', position: 1, permissions: '0', color: 0, hoist: false, mentionable: false, managed: false },
      { id: '100000000000000011', name: 'Bot', position: 5, permissions: '8', color: 0, hoist: false, mentionable: false, managed: true },
      { id: '100000000000000012', name: 'Patron', position: 6, permissions: '8', color: 0, hoist: false, mentionable: false, managed: false },
    ],
    channels: [
      { id: '100000000000000020', name: 'Accueil', type: 4, position: 0, parent_id: null, permission_overwrites: [{ id: GUILD, type: 0, allow: '0', deny: '2048' }] },
      { id: '100000000000000021', name: 'general', type: 0, position: 0, parent_id: '100000000000000020', permission_overwrites: [] },
    ],
    members: [
      { user: { id: BOT, username: 'adminbot', bot: true }, roles: ['100000000000000011'] },
      { user: { id: '100000000000000003', username: 'alice' }, nick: 'Al', roles: [] },
    ],
    messages: [],
  };
  const G = `/guilds/${GUILD}`;
  const strip = (o) => JSON.parse(JSON.stringify(o ?? {}));
  const handle = (method, p, q, body) => {
    let m;
    if (p === '/users/@me') return s.members[0].user;
    if (method === 'GET') {
      if (p === G) return { id: GUILD, name: 'Test', features: [], verification_level: 0 };
      if (p === `${G}/channels`) return s.channels;
      if (p === `${G}/roles`) return s.roles;
      if (p === `${G}/members`) return s.members;
      if (p === `${G}/webhooks`) return [{ id: '1', name: 'w', token: 'SECRET', url: 'https://discord.com/api/webhooks/123/SECRET-abc' }];
      if (p === `${G}/members/search`) return s.members.filter((x) => (x.nick ?? '').startsWith(q.get('query')) || x.user.username.startsWith(q.get('query')));
      if ((m = p.match(/\/members\/(\d+)$/))) return s.members.find((x) => x.user.id === m[1]);
      if (p.endsWith('/messages')) return s.messages;
      if ((m = p.match(/^\/channels\/(\d+)$/))) return m[1] === OTHER_CHANNEL ? { id: m[1], guild_id: '999999999999999999' } : { ...s.channels.find((c) => c.id === m[1]), guild_id: GUILD };
    }
    if (method === 'POST' && p === `${G}/roles`) {
      const r = { id: id(), position: 1, color: 0, managed: false, hoist: false, mentionable: false, ...strip(body) };
      s.roles.push(r);
      return r;
    }
    if (method === 'PATCH' && p === `${G}/roles`) { for (const x of body) s.roles.find((r) => r.id === x.id).position = x.position; return s.roles; }
    if (method === 'POST' && p === `${G}/channels`) {
      const c = { id: id(), position: s.channels.length, parent_id: null, permission_overwrites: [], ...strip(body) };
      s.channels.push(c);
      return c;
    }
    if ((m = p.match(/^\/channels\/(\d+)$/))) {
      const c = s.channels.find((x) => x.id === m[1]);
      if (method === 'PATCH') return Object.assign(c, strip(body));
      if (method === 'DELETE') { s.channels = s.channels.filter((x) => x !== c); return c; }
    }
    if ((m = p.match(/^\/channels\/(\d+)\/permissions\/(\d+)$/)) && method === 'PUT') {
      const c = s.channels.find((x) => x.id === m[1]);
      c.permission_overwrites = [...c.permission_overwrites.filter((o) => o.id !== m[2]), { id: m[2], ...body }];
      return null;
    }
    if (method === 'POST' && p.endsWith('/messages')) return { id: id() };
    return null;
  };
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c)).on('end', () => {
      const url = new URL(req.url, 'http://x');
      const p = decodeURIComponent(url.pathname.replace('/v10', ''));
      const body = data ? JSON.parse(data) : undefined;
      if (req.method !== 'GET') s.writes.push({ method: req.method, path: p, body });
      if (req.method !== 'GET' && s.fail?.(p, body)) {
        res.writeHead(403, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ code: 50013, message: 'Missing Permissions' }));
      }
      const out = handle(req.method, p, url.searchParams, body);
      if (out === null || out === undefined) { res.writeHead(204); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { s, api: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
