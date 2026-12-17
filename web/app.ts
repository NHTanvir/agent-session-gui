import { esc, turn } from "./render.ts";

interface Summary {
  agent: string;
  id: string;
  project: string;
  cwd: string;
  title: string;
  updated_at: string;
  turns: number;
  models: string[];
  tokens: { input: number; output: number; cache_read: number; cache_write: number };
}

const app = document.getElementById("app") as HTMLElement;

async function api<T>(path: string): Promise<T> {
  const r = await fetch(path, { credentials: "same-origin" });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

const when = (s: string): string => (s ? s.slice(0, 16).replace("T", " ") : "");
const sessionRow = (s: Summary, snippet = ""): string => `<li><a href="#/s/${esc(s.agent)}/${esc(s.id)}/0">${esc(s.title)}</a><div class="meta">${esc(s.agent)} · ${esc(s.project)} · ${when(s.updated_at)} · ${s.turns} turns · ${esc(s.models.join(", "))} · tokens in ${s.tokens.input.toLocaleString()} / out ${s.tokens.output.toLocaleString()} / cache read ${s.tokens.cache_read.toLocaleString()}</div>${snippet ? `<div class="meta">…${esc(snippet)}…</div>` : ""}</li>`;

async function route(): Promise<void> {
  const hash = decodeURIComponent(location.hash.replace(/^#/, "")) || "/";
  const parts = hash.split("/").filter(Boolean);
  try {
    if (parts.length === 0) {
      const ps = await api<{ agent: string; project: string; cwd: string; sessions: number; updated_at: string }[]>("/api/projects");
      app.innerHTML = `<h2>Projects</h2><ul class="list">${ps.map((p) => `<li><a href="#/p/${esc(p.agent)}/${encodeURIComponent(p.cwd)}">${esc(p.project)}</a> <span class="meta">${esc(p.agent)} · ${p.sessions} sessions · ${when(p.updated_at)}<br>${esc(p.cwd)}</span></li>`).join("")}</ul>`;
    } else if (parts[0] === "p") {
      const list = await api<Summary[]>(`/api/sessions?agent=${encodeURIComponent(parts[1] ?? "")}&cwd=${encodeURIComponent(parts.slice(2).join("/"))}`);
      app.innerHTML = `<p><a href="#/">← projects</a></p><ul class="list">${list.map((s) => sessionRow(s)).join("")}</ul>`;
    } else if (parts[0] === "s") {
      const [, agent, id, pageStr] = parts;
      const page = Number(pageStr ?? 0);
      const d = await api<{ summary: Summary; pages: number; turns: Parameters<typeof turn>[0][] }>(`/api/session/${agent}/${id}?page=${page}`);
      const r = await api<{ command: string }>(`/api/resume/${agent}/${id}`);
      const nav = `<nav class="pager">${page > 0 ? `<a href="#/s/${agent}/${id}/${page - 1}">← newer pages</a>` : ""}<span class="meta">page ${page + 1} / ${d.pages}</span>${page + 1 < d.pages ? `<a href="#/s/${agent}/${id}/${page + 1}">more →</a>` : ""}</nav>`;
      app.innerHTML = `<p><a href="#/">← projects</a></p><h2>${esc(d.summary.title)}</h2><div class="cmd"><code>${esc(r.command)}</code><button id="copy">Copy resume command</button></div>${nav}${d.turns.map(turn).join("")}${nav}`;
      document.getElementById("copy")?.addEventListener("click", () => void navigator.clipboard?.writeText(r.command));
    } else if (parts[0] === "search") {
      const q = parts.slice(1).join("/");
      const hits = await api<{ session: Summary; snippet: string }[]>(`/api/search?q=${encodeURIComponent(q)}`);
      app.innerHTML = `<p><a href="#/">← projects</a></p><h2>${hits.length} sessions match “${esc(q)}”</h2><ul class="list">${hits.map((h) => sessionRow(h.session, h.snippet)).join("")}</ul>`;
    }
  } catch (error) {
    app.innerHTML = `<p>${esc((error as Error).message)}</p>`;
  }
}

document.getElementById("search")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = (document.getElementById("q") as HTMLInputElement).value.trim();
  if (q) location.hash = `#/search/${encodeURIComponent(q)}`;
});
window.addEventListener("hashchange", () => void route());
void route();
