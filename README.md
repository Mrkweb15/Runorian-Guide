# Runorian Guide

A free Discord bot that answers questions about Runoria by searching the docs in the game's GitHub repo. It doesn't use AI, so there's no API key and no per-question cost.

- `/ask question:<text>`: search the docs; anyone in the server can see the answer
- `@Runorian Guide <question>`: same thing, by mentioning the bot
- `/reload`: re-read the repo now (only people with Manage Server)

On startup the bot reads the repo's docs (Markdown and text files) through the GitHub API and splits them into sections at each heading. A question gets the best-matching section as the reply, plus the titles of a few related sections. The bot checks for new commits every `REFRESH_MINUTES` and re-indexes when it finds any.

**Answers are only as good as your docs.** The bot quotes them; it doesn't write new answers. Short sections with clear headings ("## Crafting", "### Fire Rune") work best, because headings get extra weight in the search.

## Setup

Requires Node.js 24+.

1. **Install:** `npm install`
2. **Discord app:** at https://discord.com/developers/applications, create an application named **Runorian Guide**.
   - **Bot** tab: reset the token and copy it → `DISCORD_TOKEN`.
   - **General Information**: copy the Application ID → `DISCORD_CLIENT_ID`.
   - **OAuth2 → URL Generator**: tick scopes `bot` and `applications.commands`, and the bot permissions *Send Messages*, *Read Message History* and *Add Reactions*. Open the generated URL to invite the bot to your server.
   - No privileged intents are needed.
3. **GitHub token:** create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). Limit it to the game's repo only, with **Repository permissions → Contents: Read-only** → `GITHUB_TOKEN`.
4. **Configure:** copy `.env.example` to `.env` and fill it in. Set `GITHUB_REPO=owner/name` for the **game** repo. During testing, set `DISCORD_GUILD_ID` so slash commands appear in your server right away.
5. **Run:** `npm start` (or `npm run dev` to restart when files change)

The startup log shows how many files and sections were indexed.

## Hosting on Render

A Discord bot needs a **Background Worker**; free Web Services go to sleep. The repo includes a `render.yaml`, so:

1. On https://render.com, click **New + → Blueprint** and pick this repo.
2. Fill in the values it asks for: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `GITHUB_REPO` and `GITHUB_TOKEN`.
3. Click **Apply**, then check the **Logs** tab for `Logged in as Runorian Guide#…`.

Each push to `main` redeploys the bot. Stop any copy running on your PC, or every question gets answered twice.

## Things to know

- **Anyone in the server can search everything the bot indexes.** Files that look like secrets (`.env`, keys, `credentials*`) are always skipped. Add folders of internal notes to `EXCLUDE_PATHS`.
- **What gets searched:** `.md`, `.mdx`, `.txt`, `.rst` and `.adoc` files under 200 KB, outside build and engine-cache folders. To search other file types too, such as `json` item tables, change `SEARCH_EXTENSIONS`.
- **Each user can ask once every 3 seconds** (`COOLDOWN_MS` in `src/index.ts`).

## Files

- `src/index.ts`: Discord client, slash commands, mentions
- `src/search.ts`: splitting docs into sections, the search index, reply formatting
- `src/github.ts`: fetching and filtering repo files
- `src/config.ts`: environment variables
