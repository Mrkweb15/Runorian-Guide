# Runorian Guide

Discord bot that answers questions about Runoria, using what's in the game's GitHub repo (docs, data files and code) and Claude.

- `/ask question:<text>`: ask a question; anyone in the server can see the answer
- `@Bot <question>`: same thing, by mentioning the bot
- `/reload`: re-read the repo now (only people with Manage Server)

On startup the bot reads the repo through the GitHub API. It checks for new commits every `REFRESH_MINUTES` and loads them. Each question goes to Claude along with the whole repo snapshot. The snapshot is cached for an hour, so follow-up questions pay about 5% of the normal input price for it.

## Setup

Requires Node.js 24+.

1. **Install:** `npm install`
2. **Discord app:** at https://discord.com/developers/applications, create an application.
   - **Bot** tab: reset the token and copy it → `DISCORD_TOKEN`.
   - **General Information**: copy the Application ID → `DISCORD_CLIENT_ID`.
   - **OAuth2 → URL Generator**: tick scopes `bot` and `applications.commands`, and the bot permissions *Send Messages*, *Read Message History* and *Add Reactions*. Open the generated URL to invite the bot to your server.
   - No privileged intents are needed.
3. **GitHub token:** create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). Limit it to the game's repo only, with **Repository permissions → Contents: Read-only** → `GITHUB_TOKEN`.
4. **Claude:** run `ant auth login`, or set `ANTHROPIC_API_KEY` (from https://platform.claude.com).
5. **Configure:** copy `.env.example` to `.env` and fill it in. Set `GITHUB_REPO=owner/name`. During testing, set `DISCORD_GUILD_ID` so slash commands appear in your server right away.
6. **Run:** `npm start` (or `npm run dev` to restart when files change)

The startup log shows how many files were loaded and roughly how many tokens they come to.

## Things to know

- **Anyone in the server can ask about anything in the repo.** Files that look like secrets (`.env`, keys, `credentials*`) are skipped automatically, but check for anything else you'd rather keep private. Add those folders to `EXCLUDE_PATHS`.
- **Which files are read:** docs, data and config files, and source code under 200 KB each. Engine caches and build output (Unity `Library/`, Godot `.godot/`, Unreal `Intermediate/`, `node_modules/` and so on) are skipped. If the repo is bigger than `MAX_KNOWLEDGE_CHARS`, files are dropped in this order: code first, then data, then docs. The log lists what was left out.
- **Cost:** each question bills the repo snapshot as input tokens. The first question after a change or a quiet hour pays to write the cache; later ones read from it. The log prints token usage for every answer. Each user can ask once every 10 seconds (`COOLDOWN_MS` in `src/index.ts`).
- **Model:** Claude Opus 5.5 at `medium` effort by default. `CLAUDE_EFFORT=low` answers faster and costs less. If Claude's safety filter declines a question, the API automatically retries it on a fallback model.

## Files

- `src/index.ts`: Discord client, slash commands, mentions
- `src/claude.ts`: prompt, repo snapshot, and the Claude call
- `src/github.ts`: fetching and filtering repo files
- `src/config.ts`: environment variables
