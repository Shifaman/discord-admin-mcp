import { REST } from '@discordjs/rest';

const SNOWFLAKE = /^\d{17,20}$/;
export const CHANNEL_TYPES = { text: 0, voice: 2, category: 4, announcement: 5, stage: 13, forum: 15, media: 16 };
const TYPE_NAMES = new Map(Object.entries(CHANNEL_TYPES).map(([k, v]) => [v, k]));
export const typeName = (t) => TYPE_NAMES.get(t) ?? `type ${t}`;
export const isVoice = (t) => t === 2 || t === 13;

/** Discord lowercases and dashes the names of text-like channels; compare names the same way. */
export const normName = (s) => String(s).trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');

/** Discord puts new roles at position 1, so ties are common: the older role (lower id) wins. */
export const outranks = (a, b) => a.position > b.position || (a.position === b.position && BigInt(a.id) < BigInt(b.id));

const HINTS = {
  0: 'Token refusé ou requête non autorisée : relance « npm run setup » avec un token valide.',
  10004: 'Serveur introuvable : le bot n’y a pas été invité.',
  50001: 'Accès refusé. Pour lister les membres, active « Server Members Intent » dans Discord Developer Portal > Bot.',
  50013: 'Permission manquante. Le rôle du bot doit être Administrateur ET placé au-dessus des rôles et membres à gérer (Paramètres du serveur > Rôles). Le propriétaire du serveur ne peut jamais être modifié.',
  50024: 'Type de salon incompatible. Les salons annonce, conférence et média demandent un serveur Communauté.',
  50074: 'Ce salon est obligatoire pour un serveur Communauté : change d’abord le salon des règles / mises à jour.',
};

export function explainError(e) {
  if (e?.name?.startsWith('RateLimitError')) {
    const wait = Math.ceil(Math.max(e.retryAfter ?? 0, e.timeToReset ?? 0, e.sublimitTimeout ?? 0) / 1000);
    return `Limite de débit Discord : réessaie dans ${wait} s (renommer un salon est limité à 2 fois par 10 min).`;
  }
  if (e?.status && 'rawError' in e) {
    const hint = e.status === 401 ? HINTS[0] : HINTS[e.code];
    return `Discord ${e.status} (code ${e.code}) : ${e.message}${hint ? `\n→ ${hint}` : ''}`;
  }
  return e?.message ?? String(e);
}

/** Every operation is confined to one guild: names and ids are resolved against that guild only. */
export class Discord {
  constructor({ token, guildId, api }) {
    this.guildId = guildId;
    this.rest = new REST({
      version: '10',
      ...(api && { api }),
      // Wait through short limits, but do not hang a tool call for minutes.
      rejectOnRateLimit: (d) => Math.max(d.retryAfter, d.timeToReset, d.sublimitTimeout) > 30_000,
    }).setToken(token);
  }

  async req(method, path, { body, reason, query } = {}) {
    const q = query && new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    const res = await this.rest.request({ method, fullRoute: path, body, query: q, reason: reason?.slice(0, 120) });
    return res instanceof ArrayBuffer ? null : res;
  }

  g(method, sub = '', opts) {
    return this.req(method, `/guilds/${this.guildId}${sub}`, opts);
  }

  async me() {
    return (this._me ??= await this.req('GET', '/users/@me'));
  }

  channels() {
    return this.g('GET', '/channels');
  }

  roles() {
    return this.g('GET', '/roles');
  }

  /** Accepts an id, <#id>, a name, or "category/name" when a name exists twice. */
  findChannel(channels, ref, { type } = {}) {
    const pool = type === undefined ? channels : channels.filter((c) => c.type === type);
    const id = String(ref).match(/^(?:<#)?(\d{17,20})>?$/)?.[1];
    if (id) {
      const c = pool.find((x) => x.id === id);
      if (c) return c;
      throw new Error(`Salon ${id} introuvable sur ce serveur.`);
    }
    let hits = pool.filter((c) => normName(c.name) === normName(ref));
    if (!hits.length && String(ref).includes('/')) {
      const i = ref.indexOf('/');
      const [cat, name] = [ref.slice(0, i), ref.slice(i + 1)];
      const parents = channels.filter((c) => c.type === 4 && normName(c.name) === normName(cat)).map((c) => c.id);
      hits = pool.filter((c) => parents.includes(c.parent_id) && normName(c.name) === normName(name));
    }
    if (hits.length === 1) return hits[0];
    if (!hits.length) throw new Error(`Salon « ${ref} » introuvable.`);
    throw new Error(`« ${ref} » correspond à plusieurs salons, précise l’id : ${hits.map((c) => `${c.name} [${typeName(c.type)}] ${c.id}`).join(' ; ')}`);
  }

  /** Channel or thread for message operations; threads are not in the guild channel list. */
  async messageChannel(ref) {
    const id = String(ref).match(/^(?:<#)?(\d{17,20})>?$/)?.[1];
    if (!id) return this.findChannel((await this.channels()).filter((c) => c.type !== 4), ref);
    const c = await this.req('GET', `/channels/${id}`);
    if (c.guild_id !== this.guildId) throw new Error(`Le salon ${id} n’appartient pas au serveur configuré.`);
    return c;
  }

  findRole(roles, ref) {
    if (/^@?everyone$/i.test(String(ref).trim())) return roles.find((r) => r.id === this.guildId);
    const id = String(ref).match(/^(?:<@&)?(\d{17,20})>?$/)?.[1];
    const clean = String(ref).trim().replace(/^@/, '').toLowerCase();
    const hits = id ? roles.filter((r) => r.id === id) : roles.filter((r) => r.name.toLowerCase() === clean);
    if (hits.length === 1) return hits[0];
    if (!hits.length) throw new Error(`Rôle « ${ref} » introuvable.`);
    throw new Error(`« ${ref} » correspond à plusieurs rôles, précise l’id : ${hits.map((r) => `${r.name} ${r.id}`).join(' ; ')}`);
  }

  async findMember(ref) {
    const s = String(ref).trim();
    const id = s.match(/^(?:user:)?(?:<@!?)?(\d{17,20})>?$/)?.[1];
    if (id) return this.g('GET', `/members/${id}`);
    const q = s.replace(/^@/, '');
    const found = await this.g('GET', '/members/search', { query: { query: q, limit: 20 } });
    const same = (v) => v?.toLowerCase() === q.toLowerCase();
    // A username is unique, a display name is not: prefer the username.
    let hits = found.filter((m) => same(m.user.username));
    if (!hits.length) hits = found.filter((m) => same(m.nick) || same(m.user.global_name));
    if (hits.length === 1) return hits[0];
    const list = (hits.length ? hits : found).map((m) => `${m.user.username} ${m.user.id}`).join(' ; ');
    throw new Error(`Membre « ${ref} » ${hits.length ? 'ambigu' : 'introuvable'}.${list ? ` Candidats : ${list}` : ''}`);
  }

  /** Overwrite target: a role (name/id/@everyone) or a member ("user:<id>" or a mention). */
  findTarget(roles, ref) {
    const user = String(ref).match(/^(?:user:|<@!?)(\d{17,20})>?$/)?.[1];
    return user ? { id: user, type: 1 } : { id: this.findRole(roles, ref).id, type: 0 };
  }

  async allMembers() {
    const out = [];
    for (let after = '0'; ; ) {
      const page = await this.g('GET', '/members', { query: { limit: 1000, after } });
      out.push(...page);
      if (page.length < 1000) return out;
      after = page.at(-1).user.id;
    }
  }

  /** Highest role of the bot; everything it outranks can be managed. */
  async botTopRole(roles) {
    const m = await this.g('GET', `/members/${(await this.me()).id}`);
    return roles.filter((r) => m.roles.includes(r.id) || r.id === this.guildId).reduce((a, b) => (outranks(b, a) ? b : a));
  }

  /** Put the given role ids in this order (highest first), using only the slots they already occupy. */
  async orderRoles(ids, reason) {
    const roles = await this.roles();
    const bot = await this.botTopRole(roles);
    const asc = roles.filter((r) => r.id !== this.guildId && outranks(bot, r)).sort((a, b) => (outranks(a, b) ? 1 : -1));
    const blocked = ids.filter((id) => !asc.some((r) => r.id === id));
    if (blocked.length) {
      throw new Error(`Rôles au-dessus (ou au niveau) du rôle du bot, impossible à déplacer : ${blocked.map((id) => roles.find((r) => r.id === id)?.name ?? id).join(', ')}`);
    }
    const queue = [...ids].reverse();
    const wanted = asc.map((r) => (ids.includes(r.id) ? queue.shift() : r.id));
    if (wanted.every((id, i) => id === asc[i].id)) return;
    const body = wanted.map((id, i) => ({ id, position: i + 1 }));
    // New roles share the bot's position: once numbered, they must not end up above it.
    if (bot.position <= body.length) body.push({ id: bot.id, position: body.length + 1 });
    await this.g('PATCH', '/roles', { body, reason });
  }

  /** Restrict raw API calls to the configured guild. */
  async assertPathAllowed(method, path) {
    if (!/^\/[A-Za-z0-9@/_:.-]*$/.test(path) || path.split('/').includes('..') || path.split('/').includes('.')) {
      throw new Error('Chemin invalide (les paramètres vont dans « query »).');
    }
    const [, root, id, ...rest] = path.split('/');
    if (root === 'guilds' && id === this.guildId) {
      if (method === 'DELETE' && !rest.filter(Boolean).length) throw new Error('Supprimer le serveur entier est bloqué.');
      return;
    }
    if (root === 'channels' && SNOWFLAKE.test(id ?? '')) {
      const c = await this.req('GET', `/channels/${id}`);
      if (c.guild_id === this.guildId) return;
    }
    throw new Error(`Chemin refusé : seuls /guilds/${this.guildId}/… et /channels/<salon de ce serveur>/… sont autorisés.`);
  }
}
