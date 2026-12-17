import { spawn } from "node:child_process";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { parseArgs } from "node:util";
import { newToken } from "./auth.ts";
import { type AgentFilter, Index } from "./indexer.ts";
import { start } from "./server.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

const HELP = [
  "Usage: agent-session-gui [serve] [--port 7777] [--agent claude|codex|all] [--no-open] [--allow-remote]",
  "",
  "Serves a local web UI to browse, search and resume Claude Code and Codex sessions.",
  "Binds 127.0.0.1 unless --allow-remote. Remote use: ssh -L 7777:127.0.0.1:7777 host",
  "Exit codes: 0 stopped, 2 usage error, 3 port in use",
].join("\n");

export function openUrl(url: string): void {
  const [cmd, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  try {
    spawn(cmd as string, args as string[], { stdio: "ignore", detached: true })
      .on("error", () => undefined)
      .unref();
  } catch {
    // opening is best effort; the URL is printed
  }
}

export async function main(
  argv: string[],
  io: Io,
  ready?: (server: Server, url: string) => void,
): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    io.err(`error: ${(error as Error).message}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    io.out(HELP);
    return 0;
  }
  if (positionals[0] && positionals[0] !== "serve") {
    io.err(`error: unknown command "${positionals[0]}"`);
    return 2;
  }
  const agent = (values.agent ?? "all") as AgentFilter;
  if (!["claude", "codex", "all"].includes(agent)) {
    io.err("error: --agent must be claude, codex or all");
    return 2;
  }
  const port = values.port === undefined ? 7777 : Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    io.err("error: --port must be 0-65535");
    return 2;
  }
  const allowRemote = values["allow-remote"] ?? false;
  const host = allowRemote ? "0.0.0.0" : "127.0.0.1";
  const index = new Index(agent);
  index.scan();
  const token = newToken();
  let server: Server;
  try {
    server = await start({ index, token, port, host, allowRemote });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
      io.err(`error: port ${port} is in use; try --port ${port + 1}`);
      return 3;
    }
    io.err(`error: ${(error as Error).message}`);
    return 1;
  }
  const real = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${real}/?token=${token}`;
  io.out(`agent-session-gui: ${index.sessions().length} sessions. Open ${url}`);
  if (allowRemote)
    io.out("warning: --allow-remote listens on all interfaces; the token is the only protection");
  if (!values["no-open"]) openUrl(url);
  ready?.(server, url);
  if (ready) return 0;
  await new Promise<void>((resolve) => {
    process.once("SIGINT", () => {
      server.close();
      resolve();
    });
  });
  return 0;
}

const OPTIONS = {
  port: { type: "string" },
  agent: { type: "string" },
  "no-open": { type: "boolean" },
  "allow-remote": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;
