export type Block =
  | { kind: "text"; text: string }
  | { kind: "thinking"; text: string }
  | { kind: "tool_call"; id: string; name: string; input: Record<string, unknown> }
  | { kind: "tool_result"; id: string; text: string; isError: boolean }
  | { kind: "image_ref"; note: string };

export interface Turn {
  role: "user" | "assistant";
  at: string;
  sidechain: boolean;
  blocks: Block[];
}

export interface Tokens {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

export interface SessionSummary {
  agent: "claude" | "codex";
  id: string;
  project: string;
  cwd: string;
  title: string;
  started_at: string;
  updated_at: string;
  turns: number;
  models: string[];
  tokens: Tokens;
  file: string;
}

export interface Parsed {
  summary: SessionSummary;
  turns: Turn[];
}

export const emptyTokens = (): Tokens => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 });

const WRAPPERS = [
  "<command-name>",
  "<command-message>",
  "<local-command-stdout>",
  "<local-command-caveat>",
  "<system-reminder>",
  "<environment_context>",
  "<user_instructions>",
  "<ide_",
  "Caveat:",
  "[Request interrupted",
];

/** The first user text that is a real prompt, not a command or system wrapper. */
export function pickTitle(texts: string[]): string {
  for (const t of texts) {
    const s = t.trim();
    if (!s || WRAPPERS.some((w) => s.startsWith(w))) continue;
    return s.replace(/\s+/g, " ").slice(0, 80);
  }
  return "(no prompt)";
}

export const projectName = (cwd: string): string =>
  cwd
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() ||
  cwd ||
  "(unknown)";
