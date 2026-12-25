import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_FILE = path.join(ROOT, '.env');
export const BACKUP_DIR = path.join(ROOT, 'backups');

/** Read on every start of a client, so running setup does not require restarting the MCP server. */
export function loadConfig(file = ENV_FILE) {
  const values = {};
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m) values[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return {
    token: process.env.DISCORD_TOKEN || values.DISCORD_TOKEN || '',
    guildId: process.env.DISCORD_GUILD_ID || values.DISCORD_GUILD_ID || '',
  };
}
