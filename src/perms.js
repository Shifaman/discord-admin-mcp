import { PermissionFlagsBits } from 'discord-api-types/v10';

const norm = (s) => String(s).replace(/[^a-z]/gi, '').toLowerCase();
const byNorm = new Map(Object.entries(PermissionFlagsBits).map(([k, v]) => [norm(k), v]));
// Two names can share one bit (old and new name): keep one for display.
const nameByBit = new Map();
for (const [k, v] of Object.entries(PermissionFlagsBits)) nameByBit.set(v, k);

export const PERMISSION_NAMES = [...nameByBit.values()];

export function toBits(names = []) {
  let bits = 0n;
  for (const n of names) {
    const bit = byNorm.get(norm(n));
    if (bit === undefined) throw new Error(`Permission inconnue : « ${n} ». Noms valides : ${PERMISSION_NAMES.join(', ')}`);
    bits |= bit;
  }
  return bits;
}

export function toNames(bits) {
  const b = BigInt(bits ?? 0);
  return [...nameByBit].filter(([bit]) => (b & bit) === bit).map(([, name]) => name);
}

/** Merge a change into an existing overwrite; permissions that are not named stay as they are. */
export function mergeOverwrite(existing, { allow = [], deny = [], reset = [] }) {
  const a = toBits(allow);
  const d = toBits(deny);
  const r = toBits(reset);
  if (a & d) throw new Error(`Permission à la fois autorisée et refusée : ${toNames(a & d).join(', ')}`);
  const touched = a | d | r;
  return {
    allow: String((BigInt(existing?.allow ?? 0) & ~touched) | a),
    deny: String((BigInt(existing?.deny ?? 0) & ~touched) | d),
  };
}

/** Apply [{id, type, allow, deny, reset}] on top of a list of overwrites, returning a new list. */
export function mergeOverwrites(base = [], changes = []) {
  const map = new Map(base.map((o) => [o.id, { id: o.id, type: o.type, allow: String(o.allow), deny: String(o.deny) }]));
  for (const c of changes) map.set(c.id, { id: c.id, type: c.type, ...mergeOverwrite(map.get(c.id), c) });
  return [...map.values()];
}
