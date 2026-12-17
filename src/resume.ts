const SAFE_ID = /^[A-Za-z0-9_-]+$/;

const posixQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
const winQuote = (s: string): string => `"${s.replace(/"/g, '""')}"`;

/** The command to paste into your own terminal; the GUI never starts the agent itself. */
export function resumeCommand(
  agent: "claude" | "codex",
  cwd: string,
  id: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (!SAFE_ID.test(id)) throw new Error("unsafe session id");
  const run = agent === "claude" ? `claude --resume ${id}` : `codex resume ${id}`;
  if (!cwd) return run;
  return platform === "win32" ? `cd /d ${winQuote(cwd)} && ${run}` : `cd ${posixQuote(cwd)} && ${run}`;
}
