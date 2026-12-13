import MiniSearch, { type SearchResult } from "minisearch";
import { config } from "./config.ts";
import { fetchRepoSnapshot, latestCommitSha, type RepoFile, type RepoSnapshot } from "./github.ts";

/** One searchable piece of the docs: a heading's section, or part of one. */
interface Section {
  id: number;
  title: string;      // e.g. "Crafting › Recipes"
  file: string;
  text: string;
}

const MAX_SECTION_CHARS = 1000;

/** Words that carry no meaning in a question, plus the game's name, which appears everywhere. */
const STOP_WORDS = new Set(
  (
    "a an and are as at be but by can could did do does doing for from get got has have how i if in into is it its " +
    "me my of on or so than that the their them then there these they this to was we were what when where which who " +
    "why will with would you your about any some there's what's how's whats hows im i'm u pls please tell know " +
    "runoria game"
  ).split(" "),
);

function processTerm(term: string): string | null {
  const t = term.toLowerCase();
  return t.length < 2 || STOP_WORDS.has(t) ? null : t;
}

/** Make doc text read well in Discord: drop images/HTML, turn relative links into plain text. */
function cleanForDiscord(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g, "$1") // private repo: relative links lead nowhere
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Split long text on blank lines into chunks, keeping ``` code blocks balanced. */
function splitLong(text: string): string[] {
  if (text.length <= MAX_SECTION_CHARS) return [text];
  const chunks: string[] = [];
  let current = "";
  for (const para of text.split(/\n\s*\n/)) {
    if (current && current.length + para.length + 2 > MAX_SECTION_CHARS) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${para}` : para;
  }
  if (current) chunks.push(current);
  // Re-balance code fences cut by the split.
  for (let i = 0; i < chunks.length; i++) {
    if (((chunks[i].match(/```/g) ?? []).length) % 2 === 1) {
      chunks[i] += "\n```";
      if (i + 1 < chunks.length) chunks[i + 1] = "```\n" + chunks[i + 1];
    }
  }
  return chunks;
}

function fileLabel(path: string): string {
  const name = path.split("/").pop()!.replace(/\.[^.]+$/, "");
  return name.replace(/[-_]+/g, " ");
}

function sectionsFromFile(file: RepoFile, nextId: () => number): Section[] {
  const out: Section[] = [];
  const isMarkdown = /\.(md|mdx)$/i.test(file.path);
  const headingStack: string[] = [];
  let body: string[] = [];
  let inFence = false;

  const flush = () => {
    const text = cleanForDiscord(body.join("\n"));
    body = [];
    if (!text) return;
    const title = headingStack.filter(Boolean).join(" › ") || fileLabel(file.path);
    for (const part of splitLong(text)) {
      out.push({ id: nextId(), title, file: file.path, text: part });
    }
  };

  for (const line of file.content.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const heading = isMarkdown && !inFence ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (heading) {
      flush();
      const level = heading[1].length;
      headingStack.length = level - 1;
      headingStack[level - 1] = cleanForDiscord(heading[2]).replace(/[*_`]/g, "");
    } else {
      body.push(line);
    }
  }
  flush();
  return out;
}

let snapshot: RepoSnapshot | null = null;
let index: MiniSearch<Section> | null = null;
let sectionCount = 0;

function buildIndex(s: RepoSnapshot): MiniSearch<Section> {
  let id = 0;
  const sections = s.files.flatMap((f) => sectionsFromFile(f, () => id++));
  const ms = new MiniSearch<Section>({
    fields: ["title", "text"],
    storeFields: ["title", "file", "text"],
    processTerm,
    searchOptions: { boost: { title: 3 }, fuzzy: 0.2, prefix: true },
  });
  ms.addAll(sections);
  sectionCount = sections.length;
  return ms;
}

/** Load the repo, or reload it if there are new commits. Returns true if the index changed. */
export async function syncKnowledge(force = false): Promise<boolean> {
  if (!force && snapshot) {
    const sha = await latestCommitSha();
    if (sha === snapshot.commitSha) return false;
  }
  const next = await fetchRepoSnapshot();
  index = buildIndex(next);
  snapshot = next;
  console.log(
    `Indexed ${sectionCount} sections from ${next.files.length} files in ` +
      `${config.githubOwner}/${config.githubRepo}@${next.branch} (${next.commitSha.slice(0, 7)}).`,
  );
  if (next.files.length === 0) {
    console.warn(
      `No searchable files found. The bot searches these file types: ${[...config.searchExtensions].join(", ")} ` +
        `(change with SEARCH_EXTENSIONS).`,
    );
  }
  return true;
}

export function knowledgeSummary(): string {
  if (!snapshot) return "Repo not loaded yet.";
  return `${sectionCount} sections from ${snapshot.files.length} files in \`${config.githubOwner}/${config.githubRepo}@${snapshot.branch}\` (commit \`${snapshot.commitSha.slice(0, 7)}\`)`;
}

type Hit = SearchResult & Section;

export function answerQuestion(question: string): string {
  if (!index) return "I'm still reading the Runoria docs. Try again in a moment!";

  const meaningful = question.split(/\W+/).map(processTerm).filter(Boolean);
  if (meaningful.length === 0) {
    return "Can you be more specific? Try a keyword like an item, skill, place or mechanic.";
  }

  // Prefer sections that match every keyword; fall back to any keyword.
  let hits = index.search(question, { combineWith: "AND" }) as Hit[];
  if (hits.length === 0) hits = index.search(question) as Hit[];
  if (hits.length === 0) {
    return "I couldn't find anything about that in the Runoria docs. Try different words, or ask in the server!";
  }

  const [best, ...rest] = hits;
  const related = [...new Set(rest.map((h) => h.title))].filter((t) => t !== best.title).slice(0, 3);

  let reply = `**${best.title}**\n${best.text}\n-# from \`${best.file}\``;
  if (related.length) reply += `\n**Related:** ${related.join(" · ")}`;
  return reply;
}
