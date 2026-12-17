import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cookieToken, hostOk, safeEqual } from "./auth.ts";
import type { Index } from "./indexer.ts";
import { resumeCommand } from "./resume.ts";

export const PAGE_SIZE = 100;

const CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES: Record<string, string> = {
  "/": "text/html; charset=utf-8",
  "/app.js": "text/javascript; charset=utf-8",
  "/style.css": "text/css; charset=utf-8",
};

export function webDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 4; i++) {
    try {
      readFileSync(join(dir, "web", "index.html"));
      return join(dir, "web");
    } catch {
      dir = dirname(dir);
    }
  }
  return join(dirname(fileURLToPath(import.meta.url)), "web");
}

export interface Options {
  index: Index;
  token: string;
  port: number;
  host: string;
  allowRemote: boolean;
  web?: string;
}

function send(
  res: ServerResponse,
  status: number,
  type: string,
  body: string | Buffer,
  extra: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    ...extra,
  });
  res.end(body);
}

const json = (res: ServerResponse, status: number, v: unknown): void =>
  send(res, status, "application/json; charset=utf-8", JSON.stringify(v));

export function handler(o: Options): (req: IncomingMessage, res: ServerResponse) => void {
  const web = o.web ?? webDir();
  return (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (!hostOk(req, o.port, o.allowRemote)) return json(res, 403, { error: "bad Host header" });
    if (req.method !== "GET") return json(res, 405, { error: "GET only" });
    const t = url.searchParams.get("token");
    if (t !== null) {
      if (!safeEqual(t, o.token)) return json(res, 401, { error: "bad token" });
      return send(res, 302, "text/plain", "", {
        Location: "/",
        "Set-Cookie": `asg=${o.token}; HttpOnly; SameSite=Strict; Path=/`,
      });
    }
    if (!safeEqual(cookieToken(req), o.token))
      return send(
        res,
        401,
        "text/plain; charset=utf-8",
        "agent-session-gui: open the full URL printed in your terminal (it includes the token).",
      );
    try {
      const path = url.pathname;
      if (TYPES[path])
        return send(
          res,
          200,
          TYPES[path] as string,
          readFileSync(join(web, path === "/" ? "index.html" : path.slice(1))),
        );
      o.index.scan();
      if (path === "/api/projects") return json(res, 200, o.index.projects());
      if (path === "/api/sessions") {
        const agent = url.searchParams.get("agent");
        const cwd = url.searchParams.get("cwd");
        return json(
          res,
          200,
          o.index
            .sessions()
            .filter((s) => (!agent || s.agent === agent) && (cwd === null || s.cwd === cwd))
            .map(({ file: _f, ...s }) => s),
        );
      }
      if (path === "/api/search")
        return json(
          res,
          200,
          o.index
            .search(url.searchParams.get("q") ?? "")
            .map((h) => ({ session: { ...h.session, file: undefined }, snippet: h.snippet })),
        );
      const m = /^\/api\/(session|resume)\/(claude|codex)\/([A-Za-z0-9_-]+)$/.exec(path);
      if (m) {
        const [, what, agent, id] = m as unknown as [string, string, "claude" | "codex", string];
        const parsed = o.index.load(agent, id);
        if (!parsed) return json(res, 404, { error: "no such session" });
        if (what === "resume")
          return json(res, 200, { command: resumeCommand(agent, parsed.summary.cwd, id) });
        const page = Math.max(0, Number(url.searchParams.get("page") ?? 0) || 0);
        const { file: _file, ...summary } = parsed.summary;
        return json(res, 200, {
          summary,
          page,
          pages: Math.max(1, Math.ceil(parsed.turns.length / PAGE_SIZE)),
          turns: parsed.turns.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
        });
      }
      return json(res, 404, { error: "not found" });
    } catch (error) {
      return json(res, 500, { error: (error as Error).message });
    }
  };
}

export function start(o: Options): Promise<Server> {
  const server = createServer(handler(o));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port, o.host, () => resolve(server));
  });
}
