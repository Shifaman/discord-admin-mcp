import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { Discord } from './discord.js';
import { createServer } from './server.js';

let client;
let key;

/** Created lazily: the server still starts and explains itself when setup has not been run. */
function getClient() {
  const cfg = loadConfig();
  if (!cfg.token || !cfg.guildId) throw new Error('Bot non configuré : lance « npm run setup » dans le dossier du projet.');
  const k = `${cfg.token}|${cfg.guildId}`;
  if (k !== key) {
    client = new Discord(cfg);
    key = k;
  }
  return client;
}

await createServer(getClient).connect(new StdioServerTransport());
