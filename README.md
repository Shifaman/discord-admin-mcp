# discord-admin-mcp

An MCP server that lets Claude manage your Discord server through your own bot: channels, roles, permissions, members, messages and structure backups.

Independent project, not affiliated with Discord or Anthropic.

## Installation

You need [Node.js](https://nodejs.org) 20 or later.

```sh
git clone https://github.com/Shifaman/discord-admin-mcp.git
cd discord-admin-mcp
npm install
```

Then:

1. Go to https://discord.com/developers/applications > **New Application** and give it a name.
2. In the **Bot** tab:
   - turn on **Server Members Intent** and **Message Content Intent**;
   - turn off **Public Bot** (if Discord refuses: Installation tab > Install Link > None, then try again);
   - click **Reset Token** and copy the token. Never paste it in a chat.
3. In the project folder, run `npm run setup`. It asks for the token (hidden while you type), gives you the invite link with the Administrator permission, then adds the MCP server to Claude Code.
4. In Discord, go to Server Settings > Roles and drag the bot's role **to the very top**.
5. Run `npm run check` to verify everything, then open a new Claude session.

If you move the folder, run `npm run setup` again: its path is stored in Claude's config.

## What it can do

| Area | Tools |
|---|---|
| Build everything at once | `server_apply` (full blueprint, dry run first), `server_export` (backup) |
| Server | `server_overview`, `server_edit`, `audit_log` |
| Channels | `channel_create`, `channel_edit`, `channel_reorder`, `channel_delete` |
| Permissions | `permissions_get`, `permissions_set`, `permissions_copy` |
| Roles | `role_create`, `role_edit`, `role_reorder`, `role_delete` |
| Members | `member_list`, `member_roles`, `member_edit`, `member_moderate` |
| Bots | `bot_list`, `bot_invite_link` |
| Messages | `message_send`, `message_edit`, `message_read`, `message_delete` |
| Other | invites, webhooks, emojis, events, AutoMod |
| The rest of the API | `discord_request` |

## Automatic welcome messages

Copy `welcome.example.json` to `welcome.json`, then replace the server and channel ids with your own (turn on Developer Mode in Discord, right-click, **Copy ID**).

Then double-click `welcome.cmd` (Windows) or run `npm run welcome`, and keep the window open. The bot goes online and greets every new member. It also announces departures if `goodbye` is configured.

- Edit the text in `welcome.json`; no restart needed. Variables: `{mention}`, `{user}`, `{server}`, `{count}`. Each server has its own block, with `welcome` and/or `goodbye`.
- Members who join while the script is stopped are not greeted later.

## Limits set by Discord

- A bot cannot add another bot: Claude prepares the link, you click Authorize.
- The bot cannot touch roles placed above its own, or the server owner.
- A deleted channel loses its messages forever. Backups only contain the structure.
- The bot appears offline when the welcome script is not running. The MCP server still works.

## Security

- The token is stored in plain text in `.env`: do not share that file. If it leaks, click **Reset Token**, then run `npm run setup` again.
- The tools only act on the server chosen during setup.
- Deletions and sanctions show a preview and wait for `confirm=true`. This is an instruction given to Claude, not a lock: keep Claude's permission prompts on for these tools.

## Development

`npm test` runs the tests against a local fake Discord API.

## License

[MIT](LICENSE)
