import { config } from "./config.ts";

const API = "https://api.github.com";

/** Folders that are generated, vendored, or engine caches: never useful, often huge. */
const EXCLUDED_DIRS = [
  ".git/", "node_modules/", "dist/", "build/", "out/", "bin/", "obj/", "target/",
  "Library/", "Temp/", "Logs/", "UserSettings/", // Unity
  ".godot/", ".import/",                          // Godot
  "Binaries/", "Intermediate/", "Saved/", "DerivedDataCache/", // Unreal
  "vendor/", "third_party/", "ThirdParty/",
];

/** Anything that might hold secrets is skipped, since anyone in the Discord can search the repo. */
const SECRET_PATTERNS = [
  /(^|\/)\.env(\..*)?$/i,
  /(^|\/)(secrets?|credentials?)(\.[a-z]+)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /(^|\/)id_(rsa|ed25519|ecdsa)/i,
];

const MAX_FILE_BYTES = 200_000;

export interface RepoFile {
  path: string;
  content: string;
}

export interface RepoSnapshot {
  commitSha: string;
  branch: string;
  files: RepoFile[];
}

async function gh<T>(path: string, accept = "application/vnd.github+json"): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: {
      Authorization: `Bearer ${config.githubToken}`,
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "runorian-guide-discord-bot",
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub ${res.status} on ${path}: ${await res.text()}`);
  }
  return (accept.includes("raw") ? res.text() : res.json()) as Promise<T>;
}

const repoPath = () => `/repos/${config.githubOwner}/${config.githubRepo}`;

async function resolveBranch(): Promise<string> {
  if (config.githubBranch) return config.githubBranch;
  const repo = await gh<{ default_branch: string }>(repoPath());
  return repo.default_branch;
}

/** Latest commit SHA on the branch — cheap call used to decide whether to re-sync. */
export async function latestCommitSha(): Promise<string> {
  const branch = await resolveBranch();
  const commit = await gh<{ sha: string }>(`${repoPath()}/commits/${encodeURIComponent(branch)}`);
  return commit.sha;
}

function isWanted(path: string, size: number): boolean {
  if (size > MAX_FILE_BYTES) return false;
  const withSlash = `/${path}`;
  if (EXCLUDED_DIRS.some((d) => withSlash.includes(`/${d}`))) return false;
  if (config.extraExcludes.some((prefix) => path.startsWith(prefix))) return false;
  if (SECRET_PATTERNS.some((re) => re.test(path))) return false;
  const fileName = path.split("/").pop()!;
  const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  return config.searchExtensions.has(ext);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function fetchRepoSnapshot(): Promise<RepoSnapshot> {
  const branch = await resolveBranch();
  const commitSha = await latestCommitSha();

  const tree = await gh<{
    truncated: boolean;
    tree: { path: string; type: string; sha: string; size?: number }[];
  }>(`${repoPath()}/git/trees/${commitSha}?recursive=1`);
  if (tree.truncated) {
    console.warn("GitHub truncated the file tree (very large repo); some files will be missing.");
  }

  const wanted = tree.tree.filter((e) => e.type === "blob" && isWanted(e.path, e.size ?? 0));
  const files = await mapLimit(wanted, 8, async (entry) => ({
    path: entry.path,
    content: await gh<string>(`${repoPath()}/git/blobs/${entry.sha}`, "application/vnd.github.raw+json"),
  }));

  return { commitSha, branch, files: files.filter((f) => !f.content.includes("\u0000")) };
}
