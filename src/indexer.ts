import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseClaude } from "./adapters/claude.ts";
import { parseCodex } from "./adapters/codex.ts";
import type { Block, Parsed, SessionSummary } from "./adapters/types.ts";

export type AgentFilter = "claude" | "codex" | "all";

interface Entry {
  size: number;
  mtimeMs: number;
  summary: SessionSummary;
  haystack: string;
}

export const claudeDir = (): string =>
  join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
export const codexDir = (): string => join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "sessions");

function walk(dir: string, re: RegExp, out: string[] = [], depth = 0): string[] {
  if (!existsSync(dir) || depth > 6) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st: ReturnType<typeof statSync>;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (name === "subagents") continue;
      walk(p, re, out, depth + 1);
    } else if (re.test(name)) out.push(p);
  }
  return out;
}

const blockText = (b: Block): string =>
  b.kind === "text" || b.kind === "thinking"
    ? b.text
    : b.kind === "tool_result"
      ? b.text
      : b.kind === "tool_call"
        ? `${b.name} ${JSON.stringify(b.input)}`
        : "";

export class Index {
  private entries = new Map<string, Entry>();
  parses = 0;

  constructor(
    private agent: AgentFilter,
    private dirs: { claude: string; codex: string } = { claude: claudeDir(), codex: codexDir() },
  ) {}

  private parse(file: string): Parsed {
    this.parses++;
    return /rollout-.*\.jsonl$/.test(file) ? parseCodex(file) : parseClaude(file);
  }

  /** Re-read only files whose size or mtime changed. */
  scan(): void {
    const files = [
      ...(this.agent !== "codex" ? walk(this.dirs.claude, /\.jsonl$/) : []),
      ...(this.agent !== "claude" ? walk(this.dirs.codex, /^rollout-.*\.jsonl$/) : []),
    ];
    const keep = new Set(files);
    for (const f of [...this.entries.keys()]) if (!keep.has(f)) this.entries.delete(f);
    for (const f of files) {
      const st = statSync(f);
      const old = this.entries.get(f);
      if (old && old.size === st.size && old.mtimeMs === st.mtimeMs) continue;
      try {
        const parsed = this.parse(f);
        if (parsed.turns.length === 0) continue;
        const haystack = parsed.turns
          .flatMap((t) => t.blocks.map(blockText))
          .join("\n")
          .slice(0, 400_000)
          .toLowerCase();
        this.entries.set(f, { size: st.size, mtimeMs: st.mtimeMs, summary: parsed.summary, haystack });
      } catch {
        // an unreadable file is skipped
      }
    }
  }

  sessions(): SessionSummary[] {
    return [...this.entries.values()]
      .map((e) => e.summary)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  projects(): { agent: string; project: string; cwd: string; sessions: number; updated_at: string }[] {
    const m = new Map<
      string,
      { agent: string; project: string; cwd: string; sessions: number; updated_at: string }
    >();
    for (const s of this.sessions()) {
      const k = `${s.agent}\0${s.cwd}`;
      const p = m.get(k) ?? {
        agent: s.agent,
        project: s.project,
        cwd: s.cwd,
        sessions: 0,
        updated_at: s.updated_at,
      };
      p.sessions++;
      if (s.updated_at > p.updated_at) p.updated_at = s.updated_at;
      m.set(k, p);
    }
    return [...m.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  find(agent: string, id: string): SessionSummary | undefined {
    return this.sessions().find((s) => s.agent === agent && s.id === id);
  }

  load(agent: string, id: string): Parsed | undefined {
    const s = this.find(agent, id);
    return s ? this.parse(s.file) : undefined;
  }

  search(q: string, limit = 50): { session: SessionSummary; snippet: string }[] {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const hits: { session: SessionSummary; snippet: string }[] = [];
    for (const e of this.entries.values()) {
      const at = e.haystack.indexOf(needle);
      if (at === -1) continue;
      hits.push({
        session: e.summary,
        snippet: e.haystack.slice(Math.max(0, at - 50), at + needle.length + 70).replace(/\s+/g, " "),
      });
    }
    return hits.sort((a, b) => b.session.updated_at.localeCompare(a.session.updated_at)).slice(0, limit);
  }
}
