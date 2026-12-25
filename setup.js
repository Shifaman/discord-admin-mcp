// Interactive setup: checks the bot token, invites the bot, picks the guild, registers the MCP server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { ENV_FILE, loadConfig, ROOT } from './src/config.js';
import { Discord, explainError, outranks } from './src/discord.js';

const CLAUDE_CONFIG = path.join(os.homedir(), '.claude.json');
const SERVER_NAME = 'discord-admin';

/** Read a line without showing it on screen. */
function askSecret(label) {
  if (!process.stdin.isTTY) throw new Error('Lance cette commande dans un vrai terminal.');
  process.stdout.write(label);
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const finish = (fn) => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', onData);
      process.stdout.write('\n');
      fn();
    };
    const onData = (chunk) => {
      // Strip bracketed-paste markers some terminals add around pasted text.
      for (const ch of chunk.replace(/\x1b\[20[01]~/g, '')) {
        if (ch === '\u0003') return finish(() => reject(new Error('Annulé.')));
        if (ch === '\r' || ch === '\n') return finish(() => resolve(value.trim()));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') { value += ch; process.stdout.write('*'); }
      }
    };
    process.stdin.on('data', onData);
  });
}

async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}

/** Add the server to a Claude config, keeping everything else and a backup of the original. */
export function registerMcp(file, entry) {
  const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '{}';
  const config = JSON.parse(raw);
  config.mcpServers = { ...config.mcpServers, [SERVER_NAME]: entry };
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-discord-${Date.now()}`);
  const tmp = `${file}.tmp-discord`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, file);
}

async function check(d) {
  const [g, roles, me, app] = await Promise.all([d.g('GET'), d.roles(), d.me(), d.req('GET', '/applications/@me')]);
  const member = await d.g('GET', `/members/${me.id}`);
  const mine = roles.filter((r) => member.roles.includes(r.id) || r.id === d.guildId);
  const admin = mine.some((r) => BigInt(r.permissions) & 8n);
  const top = await d.botTopRole(roles);
  const above = roles.filter((r) => outranks(r, top)).map((r) => r.name);
  const flags = app.flags ?? 0;
  console.log(`\nServeur : ${g.name}\nBot     : ${me.username}`);
  console.log(`${admin ? '[OK]' : '[!!]'} Permission Administrateur`);
  console.log(above.length ? `[!!] Rôles au-dessus du bot, qu'il ne pourra pas gérer : ${above.join(', ')}\n     Paramètres du serveur > Rôles : glisse le rôle du bot tout en haut.` : '[OK] Rôle du bot tout en haut');
  console.log(`${flags & (1 << 14 | 1 << 15) ? '[OK]' : '[!!]'} Server Members Intent (lister les membres)`);
  console.log(`${flags & (1 << 18 | 1 << 19) ? '[OK]' : '[!!]'} Message Content Intent (lire le texte des messages)`);
  if (app.bot_public) console.log('[i]  Bot public : décoche « Public Bot » pour que personne d’autre ne puisse l’inviter.');
}

async function main() {
  const saved = loadConfig();
  if (process.argv.includes('--check')) {
    if (!saved.token || !saved.guildId) throw new Error('Pas encore configuré : lance « npm run setup ».');
    return check(new Discord(saved));
  }

  console.log('Configuration du bot Discord. Le token reste sur ce PC, dans le fichier .env.\n');
  let token = saved.token;
  if (!token || (await ask('Un token est déjà enregistré. Le garder ? (O/n) ')).toLowerCase() === 'n') {
    token = await askSecret('Colle le token du bot puis Entrée : ');
  }
  const d = new Discord({ token, guildId: '' });
  const me = await d.me();
  const app = await d.req('GET', '/applications/@me');
  console.log(`Token valide, bot : ${me.username}`);

  let guilds = await d.req('GET', '/users/@me/guilds');
  while (!guilds.length || (await ask(`Le bot est sur : ${guilds.map((g) => g.name).join(', ')}. L'inviter sur un autre serveur ? (o/N) `)).toLowerCase() === 'o') {
    console.log(`\nOuvre ce lien, choisis ton serveur et valide :\nhttps://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=8\n`);
    await ask('Entrée une fois le bot ajouté… ');
    guilds = await d.req('GET', '/users/@me/guilds');
  }
  let guild = guilds[0];
  if (guilds.length > 1) {
    guilds.forEach((g, i) => console.log(`${i + 1}. ${g.name}`));
    do { guild = guilds[Number(await ask('Numéro du serveur à gérer : ')) - 1]; } while (!guild);
  }

  fs.writeFileSync(ENV_FILE, `DISCORD_TOKEN=${token}\nDISCORD_GUILD_ID=${guild.id}\n`, { mode: 0o600 });
  await check(new Discord({ token, guildId: guild.id }));

  const entry = { type: 'stdio', command: process.execPath, args: [path.join(ROOT, 'src', 'index.js')], env: {} };
  if ((await ask(`\nAjouter le serveur MCP « ${SERVER_NAME} » à Claude Code (${CLAUDE_CONFIG}) ? (O/n) `)).toLowerCase() !== 'n') {
    registerMcp(CLAUDE_CONFIG, entry);
    console.log('Ajouté. Ouvre une nouvelle session Claude pour l’utiliser.');
  } else {
    console.log(`À ajouter toi-même dans mcpServers :\n${JSON.stringify({ [SERVER_NAME]: entry }, null, 2)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'setup.js')) {
  main().catch((e) => { console.error(`\nErreur : ${explainError(e)}`); process.exitCode = 1; });
}
