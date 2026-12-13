function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Missing required environment variable ${name}. See .env.example.`);
    process.exit(1);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

function list(name: string, fallback: string): string[] {
  return optional(name, fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const repo = required("GITHUB_REPO");
const [owner, name] = repo.split("/");
if (!owner || !name) {
  console.error(`GITHUB_REPO must look like "owner/name", got "${repo}".`);
  process.exit(1);
}

export const config = {
  discordToken: required("DISCORD_TOKEN"),
  discordClientId: required("DISCORD_CLIENT_ID"),
  discordGuildId: process.env.DISCORD_GUILD_ID?.trim() || undefined,

  githubOwner: owner,
  githubRepo: name,
  githubBranch: process.env.GITHUB_BRANCH?.trim() || undefined,
  githubToken: required("GITHUB_TOKEN"),

  refreshMinutes: Number(optional("REFRESH_MINUTES", "60")),
  /** File types the bot searches. Docs by default: code makes poor answers for players. */
  searchExtensions: new Set(list("SEARCH_EXTENSIONS", "md,mdx,txt,rst,adoc").map((e) => e.toLowerCase())),
  extraExcludes: list("EXCLUDE_PATHS", ""),
};
