// Long-running listener: posts a message when someone joins or leaves the servers listed in welcome.json.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, escapeMarkdown, Events, GatewayIntentBits, Partials } from 'discord.js';
import { loadConfig, ROOT } from './config.js';

const LOCK_PORT = 47613;
const log = (...a) => console.log(new Date().toLocaleString('fr-FR'), ...a);
// Read at each arrival, so edits to the text apply without a restart.
const SETTINGS_FILE = path.join(ROOT, 'welcome.json');
const readSettings = () => JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));

/** Only the member concerned can be notified; other people's names are escaped, never interpreted. */
export function buildMessage(member, s) {
  const values = {
    mention: `<@${member.id}>`,
    user: escapeMarkdown(member.user.globalName ?? member.user.username).replace(/https?:\/\//gi, ''),
    server: member.guild.name,
    count: member.guild.memberCount,
  };
  const fill = (t) => t?.replace(/\{(mention|user|server|count)\}/g, (_, k) => String(values[k]));
  return {
    content: fill(s.text),
    embeds: [{
      title: fill(s.title),
      description: fill(s.description),
      color: parseInt(s.color.replace('#', ''), 16),
      thumbnail: { url: member.displayAvatarURL({ size: 256 }) },
      footer: { text: fill(s.footer) },
    }],
    allowedMentions: { parse: [], users: [member.id] },
  };
}

/** kind is "welcome" or "goodbye"; a server without that entry stays silent. */
export async function announce(kind, member, settings) {
  const s = settings[member.guild.id]?.[kind];
  if (!s || member.user.bot) return false;
  const channel = await member.guild.channels.fetch(s.channel_id);
  await channel.send(buildMessage(member, s));
  return true;
}

/** Two copies running would post every welcome twice. */
function takeLock() {
  return new Promise((resolve, reject) => {
    net.createServer().once('error', () => reject(new Error('Le script de bienvenue tourne déjà.'))).once('listening', resolve).listen(LOCK_PORT, '127.0.0.1');
  });
}

async function main() {
  const { token } = loadConfig();
  if (!token) throw new Error('Bot non configuré : lance « npm run setup ».');
  if (!fs.existsSync(SETTINGS_FILE)) throw new Error('welcome.json absent : copie welcome.example.json sous ce nom et mets tes identifiants.');
  readSettings();
  await takeLock();
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers], partials: [Partials.GuildMember, Partials.User] });
  client.once(Events.ClientReady, (c) => log(`${c.user.username} est en ligne sur : ${c.guilds.cache.map((g) => `${g.name}${readSettings()[g.id] ? "" : " (non configuré)"}`).join(", ")}`));
  for (const [event, kind] of [[Events.GuildMemberAdd, 'welcome'], [Events.GuildMemberRemove, 'goodbye']]) {
    client.on(event, async (member) => {
      try {
        if (await announce(kind, member, readSettings())) log(`${member.guild.name} : ${kind} pour ${member.user.username}`);
      } catch (e) {
        log(`${member.guild.name} : échec ${kind} pour ${member.user?.username ?? member.id} : ${e.message}`);
      }
    });
  }
  client.on(Events.Error, (e) => log(`Erreur : ${e.message}`));
  await client.login(token);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { log(`Erreur : ${e.message}`); process.exit(1); });
}
