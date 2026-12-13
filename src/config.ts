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

const repo = required("GITHUB_REPO");
const [owner, name] = repo.split("/");
if (!owner || !name) {
  console.error(`GITHUB_REPO must look like "owner/name", got "${repo}".`);
  process.exit(1);
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];
const effort = optional("CLAUDE_EFFORT", "medium") as Effort;
if (!EFFORTS.includes(effort)) {
  console.error(`CLAUDE_EFFORT must be one of ${EFFORTS.join(", ")}.`);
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

  model: optional("CLAUDE_MODEL", "claude-opus-5-5"),
  effort,

  refreshMinutes: Number(optional("REFRESH_MINUTES", "60")),
  maxKnowledgeChars: Number(optional("MAX_KNOWLEDGE_CHARS", "2500000")),
  extraExcludes: optional("EXCLUDE_PATHS", "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};
