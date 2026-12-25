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
  if (!process.stdin.isTTY) throw new Error('Run this command in a real terminal.');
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
        if (ch === '\u0003') return finish(() => reject(new Error('Cancelled.')));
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
  console.log(`\nServer: ${g.name}\nBot:    ${me.username}`);
  console.log(`${admin ? '[OK]' : '[!!]'} Administrator permission`);
  console.log(above.length ? `[!!] Roles above the bot, which it cannot manage: ${above.join(', ')}\n     Server Settings > Roles: drag the bot’s role to the top.` : '[OK] Bot role at the top');
  console.log(`${flags & (1 << 14 | 1 << 15) ? '[OK]' : '[!!]'} Server Members Intent (list members)`);
  console.log(`${flags & (1 << 18 | 1 << 19) ? '[OK]' : '[!!]'} Message Content Intent (read message text)`);
  if (app.bot_public) console.log('[i]  Public bot: turn off "Public Bot" so nobody else can invite it.');
}

async function main() {
  const saved = loadConfig();
  if (process.argv.includes('--check')) {
    if (!saved.token || !saved.guildId) throw new Error('Not configured yet: run "npm run setup".');
    return check(new Discord(saved));
  }

  console.log('Discord bot setup. The token stays on this computer, in the .env file.\n');
  let token = saved.token;
  if (!token || (await ask('A token is already saved. Keep it? (Y/n) ')).toLowerCase() === 'n') {
    token = await askSecret('Paste the bot token, then press Enter: ');
  }
  const d = new Discord({ token, guildId: '' });
  const me = await d.me();
  const app = await d.req('GET', '/applications/@me');
  console.log(`Valid token, bot: ${me.username}`);

  let guilds = await d.req('GET', '/users/@me/guilds');
  while (!guilds.length || (await ask(`The bot is on: ${guilds.map((g) => g.name).join(', ')}. Invite it to another server? (y/N) `)).toLowerCase() === 'y') {
    console.log(`\nOpen this link, pick your server and approve:\nhttps://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=8\n`);
    await ask('Press Enter once the bot is added… ');
    guilds = await d.req('GET', '/users/@me/guilds');
  }
  let guild = guilds[0];
  if (guilds.length > 1) {
    guilds.forEach((g, i) => console.log(`${i + 1}. ${g.name}`));
    do { guild = guilds[Number(await ask('Number of the server to manage: ')) - 1]; } while (!guild);
  }

  fs.writeFileSync(ENV_FILE, `DISCORD_TOKEN=${token}\nDISCORD_GUILD_ID=${guild.id}\n`, { mode: 0o600 });
  await check(new Discord({ token, guildId: guild.id }));

  const entry = { type: 'stdio', command: process.execPath, args: [path.join(ROOT, 'src', 'index.js')], env: {} };
  if ((await ask(`\nAdd the "${SERVER_NAME}" MCP server to Claude Code (${CLAUDE_CONFIG})? (Y/n) `)).toLowerCase() !== 'n') {
    registerMcp(CLAUDE_CONFIG, entry);
    console.log('Added. Open a new Claude session to use it.');
  } else {
    console.log(`Add this yourself under mcpServers:\n${JSON.stringify({ [SERVER_NAME]: entry }, null, 2)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'setup.js')) {
  main().catch((e) => { console.error(`\nError: ${explainError(e)}`); process.exitCode = 1; });
}
