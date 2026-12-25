# discord-admin-mcp

Serveur MCP qui permet à Claude d'administrer ton serveur Discord via ton propre bot : salons, rôles, permissions, membres, messages, sauvegarde de la structure.

> **English:** an MCP server that lets Claude manage your Discord server through your own bot (channels, roles, permissions, members, messages). Tool descriptions and messages are in French.

Projet indépendant, non affilié à Discord ni à Anthropic.

## Installation

Il faut [Node.js](https://nodejs.org) 20 ou plus récent.

```sh
git clone https://github.com/Shifaman/discord-admin-mcp.git
cd discord-admin-mcp
npm install
```

Puis :

1. Va sur https://discord.com/developers/applications > **New Application**, donne un nom.
2. Onglet **Bot** :
   - active **Server Members Intent** et **Message Content Intent** ;
   - décoche **Public Bot** (si Discord refuse : onglet Installation > Install Link > None, puis réessaie) ;
   - clique **Reset Token** et copie le token. Ne le colle jamais dans un chat.
3. Dans ce dossier : `npm run setup`. L'assistant demande le token (caché), donne le lien d'invitation avec la permission Administrateur, puis ajoute le MCP à Claude Code.
4. Dans Discord, Paramètres du serveur > Rôles : glisse le rôle du bot **tout en haut**.
5. `npm run check` vérifie tout. Ouvre ensuite une nouvelle session Claude.

Si tu déplaces ce dossier, relance `npm run setup` : le chemin est enregistré dans la config de Claude.

## Ce qu'il sait faire

| Domaine | Outils |
|---|---|
| Tout construire d'un coup | `server_apply` (plan complet, simulation d'abord), `server_export` (sauvegarde) |
| Serveur | `server_overview`, `server_edit`, `audit_log` |
| Salons | `channel_create`, `channel_edit`, `channel_reorder`, `channel_delete` |
| Permissions | `permissions_get`, `permissions_set`, `permissions_copy` |
| Rôles | `role_create`, `role_edit`, `role_reorder`, `role_delete` |
| Membres | `member_list`, `member_roles`, `member_edit`, `member_moderate` |
| Bots | `bot_list`, `bot_invite_link` |
| Messages | `message_send`, `message_edit`, `message_read`, `message_delete` |
| Divers | invitations, webhooks, emojis, événements, AutoMod |
| Le reste de l'API | `discord_request` |

## Message de bienvenue automatique

Copie `welcome.example.json` en `welcome.json`, puis remplace les identifiants de serveur et de salon par les tiens (mode développeur de Discord, clic droit, **Copier l'identifiant**).

Double-clique ensuite sur `bienvenue.cmd` (Windows) ou lance `npm run welcome`, et laisse la fenêtre ouverte. Le bot passe en ligne et accueille chaque nouveau membre (et salue les départs si `goodbye` est configuré).

- Le texte se modifie dans `welcome.json`, sans redémarrage. Variables : `{mention}`, `{user}`, `{server}`, `{count}`. Chaque serveur a son bloc, avec `welcome` et/ou `goodbye`.
- Les arrivées pendant que le script est arrêté ne sont pas rattrapées.

## Limites imposées par Discord

- Un bot ne peut pas en ajouter un autre : Claude prépare le lien, tu cliques sur Autoriser.
- Le bot ne peut pas toucher aux rôles placés au-dessus du sien, ni au propriétaire.
- Un salon supprimé perd ses messages pour toujours. Les sauvegardes ne contiennent que la structure.
- Le bot apparaît hors ligne quand le script de bienvenue ne tourne pas. Le MCP fonctionne quand même.

## Sécurité

- Le token est en clair dans `.env` : ne partage pas ce fichier. En cas de fuite, **Reset Token** puis `npm run setup`.
- Les outils agissent uniquement sur le serveur choisi à l'installation.
- Les suppressions et sanctions affichent un aperçu et attendent `confirm=true`. C'est une consigne donnée à Claude, pas un verrou : garde les demandes d'autorisation de Claude actives pour ces outils.

## Développement

`npm test` lance les tests sur une fausse API Discord locale.
