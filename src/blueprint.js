import fs from 'node:fs';
import path from 'node:path';
import { BACKUP_DIR } from './config.js';
import { CHANNEL_TYPES, isVoice, normName, typeName } from './discord.js';
import { mergeOverwrites, toBits, toNames } from './perms.js';

export const parseColor = (c) => (c === undefined ? undefined : parseInt(String(c).replace('#', ''), 16));
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** Discord channel payload from the friendly fields used by every tool. */
export function channelBody(c) {
  return {
    name: c.name,
    type: c.type === undefined ? undefined : CHANNEL_TYPES[c.type],
    topic: c.topic,
    nsfw: c.nsfw,
    rate_limit_per_user: c.slowmode,
    user_limit: c.user_limit,
    bitrate: c.bitrate,
    available_tags: c.tags?.map((name) => ({ name })),
  };
}

export const roleBody = (r) => ({
  name: r.name,
  color: parseColor(r.color),
  hoist: r.hoist,
  mentionable: r.mentionable,
  permissions: r.permissions && String(toBits(r.permissions)),
});

const byPosition = (a, b) => a.position - b.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);
const sameChannelKind = (a, b) => a === b || isVoice(a) === isVoice(b);

export async function exportBlueprint(d) {
  const [guild, channels, roles] = await Promise.all([d.g('GET'), d.channels(), d.roles()]);
  const roleRef = (id) => {
    if (id === d.guildId) return '@everyone';
    const r = roles.find((x) => x.id === id);
    return r && roles.filter((x) => x.name.toLowerCase() === r.name.toLowerCase()).length === 1 ? r.name : id;
  };
  const perms = (c) =>
    c.permission_overwrites?.map((o) => ({
      target: o.type === 1 ? `user:${o.id}` : roleRef(o.id),
      allow: toNames(o.allow),
      deny: toNames(o.deny),
    }));
  const chan = (c) => ({
    name: c.name,
    type: typeName(c.type),
    topic: c.topic || undefined,
    nsfw: c.nsfw || undefined,
    slowmode: c.rate_limit_per_user || undefined,
    user_limit: c.user_limit || undefined,
    bitrate: isVoice(c.type) ? c.bitrate : undefined,
    tags: c.available_tags?.length ? c.available_tags.map((t) => t.name) : undefined,
    permissions: perms(c),
  });
  const known = channels.filter((c) => Object.values(CHANNEL_TYPES).includes(c.type)).sort(byPosition);
  const inside = (id) => known.filter((c) => c.type !== 4 && (c.parent_id ?? null) === id).map(chan);
  return {
    server: guild.name,
    exported_at: new Date().toISOString(),
    roles: roles
      .filter((r) => !r.managed)
      .sort((a, b) => byPosition(b, a))
      .map((r) => ({ name: r.name, color: hex(r.color), hoist: r.hoist, mentionable: r.mentionable, permissions: toNames(r.permissions) })),
    categories: known.filter((c) => c.type === 4).map((c) => ({ name: c.name, permissions: perms(c), channels: inside(c.id) })),
    channels: inside(null),
  };
}

export async function saveBackup(d, label = 'backup') {
  const bp = await exportBlueprint(d);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(bp, null, 2));
  return { file, blueprint: bp };
}

export function readBackup(name) {
  if (path.basename(name) !== name) throw new Error('Donne seulement le nom du fichier, présent dans le dossier backups.');
  return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, name), 'utf8'));
}

function duplicates(items, key) {
  const seen = new Set();
  return items.filter((i) => seen.size === seen.add(key(i)).size).map((i) => i.name);
}

/**
 * Create what is missing, matching existing items by name. Never deletes.
 * Everything is validated before the first write, and a rerun resumes after a failure.
 */
export async function applyBlueprint(d, bp, { dryRun = true, updateExisting = false, reason } = {}) {
  let [channels, roles] = await Promise.all([d.channels(), d.roles()]);
  const wantRoles = bp.roles ?? [];
  const categories = bp.categories ?? [];
  const groups = [...categories.map((cat) => ({ cat, list: cat.channels ?? [] })), { cat: null, list: bp.channels ?? [] }];

  // --- validation
  const problems = [];
  const check = (fn) => { try { fn(); } catch (e) { problems.push(e.message); } };
  const isEveryone = (n) => /^@?everyone$/i.test(n);
  const kindKey = (c) => `${normName(c.name)}|${isVoice(CHANNEL_TYPES[c.type ?? 'text'])}`;
  for (const n of duplicates(wantRoles, (r) => r.name.toLowerCase())) problems.push(`Rôle en double dans le plan : ${n}`);
  for (const n of duplicates(categories, (c) => normName(c.name))) problems.push(`Catégorie en double dans le plan : ${n}`);
  const planned = new Set(wantRoles.map((r) => r.name.toLowerCase()));
  const checkPerms = (list = []) => {
    for (const p of list) {
      check(() => mergeOverwrites([], [{ ...p, id: '0', type: 0 }]));
      if (!planned.has(p.target.replace(/^@/, '').toLowerCase())) check(() => d.findTarget(roles, p.target));
    }
  };
  for (const r of wantRoles) {
    check(() => toBits(r.permissions));
    if (!isEveryone(r.name) && roles.some((x) => x.name.toLowerCase() === r.name.toLowerCase())) check(() => d.findRole(roles, r.name));
  }
  for (const { cat, list } of groups) {
    if (cat) {
      checkPerms(cat.permissions);
      if (channels.filter((c) => c.type === 4 && normName(c.name) === normName(cat.name)).length > 1) problems.push(`Plusieurs catégories existantes s’appellent « ${cat.name} ».`);
    }
    if (cat && list.length > 50) problems.push(`Catégorie « ${cat.name} » : 50 salons maximum.`);
    for (const n of duplicates(list, kindKey)) problems.push(`Salon en double dans « ${cat?.name ?? 'sans catégorie'} » : ${n}`);
    for (const c of list) checkPerms(c.permissions);
  }
  if (problems.length) throw new Error(`Plan refusé, rien n’a été modifié :\n- ${[...new Set(problems)].join('\n- ')}`);

  // --- execution
  const done = [];
  const kept = [];
  const createdRoles = [];
  const resolve = (list = []) => list.map((p) => ({ ...p, ...d.findTarget(roles, p.target) }));
  let step = '';
  try {
    for (const r of wantRoles) {
      step = `rôle ${r.name}`;
      const existing = isEveryone(r.name)
        ? roles.find((x) => x.id === d.guildId)
        : roles.find((x) => x.name.toLowerCase() === r.name.toLowerCase());
      if (existing && !updateExisting) { kept.push(step); continue; }
      if (!dryRun) {
        if (!existing) {
          const role = await d.g('POST', '/roles', { body: { permissions: '0', ...JSON.parse(JSON.stringify(roleBody(r))) }, reason });
          roles.push(role);
          createdRoles.push(role.id);
        } else {
          const body = existing.id === d.guildId ? { permissions: roleBody(r).permissions } : roleBody(r);
          await d.g('PATCH', `/roles/${existing.id}`, { body, reason });
        }
      }
      done.push(`${existing ? 'modifier' : 'créer'} ${step}`);
    }
    if (createdRoles.length > 1) {
      step = 'ordre des rôles';
      await d.orderRoles(createdRoles, reason);
    }

    for (const { cat, list } of groups) {
      let parent = null;
      if (cat) {
        step = `catégorie ${cat.name}`;
        parent = channels.find((c) => c.type === 4 && normName(c.name) === normName(cat.name));
        if (parent && !updateExisting) kept.push(step);
        else {
          done.push(`${parent ? 'modifier' : 'créer'} ${step}`);
          if (!dryRun) {
            const permission_overwrites = cat.permissions && mergeOverwrites(parent?.permission_overwrites, resolve(cat.permissions));
            parent = parent
              ? await d.req('PATCH', `/channels/${parent.id}`, { body: { permission_overwrites }, reason })
              : await d.g('POST', '/channels', { body: { name: cat.name, type: 4, permission_overwrites }, reason });
          }
        }
      }
      for (const c of list) {
        const type = CHANNEL_TYPES[c.type ?? 'text'];
        step = `salon ${cat ? `${cat.name}/` : ''}${c.name} [${c.type ?? 'text'}]`;
        const existing = (!cat || parent) && channels.find(
          (x) => x.type !== 4 && (x.parent_id ?? null) === (parent?.id ?? null) && sameChannelKind(x.type, type) && normName(x.name) === normName(c.name),
        );
        if (existing && !updateExisting) { kept.push(step); continue; }
        if (!dryRun) {
          if (existing) {
            // Type and name already match; sending them again would burn the strict rename limit.
            const { name, type: _t, ...body } = channelBody(c);
            if (c.permissions) body.permission_overwrites = mergeOverwrites(existing.permission_overwrites, resolve(c.permissions));
            await d.req('PATCH', `/channels/${existing.id}`, { body, reason });
          } else {
            const permission_overwrites = mergeOverwrites(parent?.permission_overwrites, resolve(c.permissions));
            await d.g('POST', '/channels', { body: { ...channelBody(c), type, parent_id: parent?.id, permission_overwrites }, reason });
          }
        }
        done.push(`${existing ? 'modifier' : 'créer'} ${step}`);
      }
    }
  } catch (e) {
    e.message = `Arrêt à l’étape « ${step} » : ${e.message}\nDéjà fait : ${done.join(', ') || 'rien'}.\nRelancer le même plan reprend sans créer de doublon.`;
    throw e;
  }
  return { simulation: dryRun, actions: done, deja_present: kept };
}
