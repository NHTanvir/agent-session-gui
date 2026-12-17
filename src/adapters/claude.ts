import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { type Block, emptyTokens, type Parsed, pickTitle, projectName, type Turn } from "./types.ts";

type Obj = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function resultText(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c))
    return c
      .map((x) =>
        x && typeof x === "object" && (x as Obj).type === "text" ? String((x as Obj).text) : "[non-text]",
      )
      .join("\n");
  return "";
}

function blocks(content: unknown): Block[] {
  if (typeof content === "string") return [{ kind: "text", text: content }];
  const out: Block[] = [];
  for (const b of Array.isArray(content) ? (content as Obj[]) : []) {
    if (b.type === "text") out.push({ kind: "text", text: String(b.text ?? "") });
    else if (b.type === "thinking") out.push({ kind: "thinking", text: String(b.thinking ?? "") });
    else if (b.type === "tool_use")
      out.push({ kind: "tool_call", id: String(b.id), name: String(b.name), input: (b.input ?? {}) as Obj });
    else if (b.type === "tool_result")
      out.push({
        kind: "tool_result",
        id: String(b.tool_use_id),
        text: resultText(b.content),
        isError: b.is_error === true,
      });
    else if (b.type === "image") out.push({ kind: "image_ref", note: "image (not shown)" });
  }
  return out;
}

export function parseClaude(file: string, text = readFileSync(file, "utf8")): Parsed {
  const turns: Turn[] = [];
  const tokens = emptyTokens();
  const models = new Set<string>();
  const seen = new Set<string>();
  const userTexts: string[] = [];
  let cwd = "";
  let id = basename(file, ".jsonl");
  let first = "";
  let last = "";
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row: Obj;
    try {
      row = JSON.parse(line) as Obj;
    } catch {
      continue;
    }
    if (typeof row.sessionId === "string") id = row.sessionId;
    if (typeof row.cwd === "string" && !cwd) cwd = row.cwd;
    const at = typeof row.timestamp === "string" ? row.timestamp : "";
    if (at) {
      first ||= at;
      last = at;
    }
    if ((row.type !== "user" && row.type !== "assistant") || !row.message || typeof row.message !== "object")
      continue;
    const m = row.message as Obj;
    const bs = blocks(m.content);
    if (bs.length === 0) continue;
    if (row.type === "assistant") {
      if (typeof m.model === "string" && m.model !== "<synthetic>") models.add(m.model);
      const key = `${String(m.id)}:${String(row.requestId)}`;
      const u = (m.usage ?? {}) as Obj;
      if (m.id && !seen.has(key)) {
        seen.add(key);
        tokens.input += num(u.input_tokens);
        tokens.output += num(u.output_tokens);
        tokens.cache_read += num(u.cache_read_input_tokens);
        tokens.cache_write += num(u.cache_creation_input_tokens);
      }
    } else if (row.isSidechain !== true && row.isMeta !== true)
      for (const b of bs) if (b.kind === "text") userTexts.push(b.text);
    turns.push({ role: row.type, at, sidechain: row.isSidechain === true, blocks: bs });
  }
  return {
    turns,
    summary: {
      agent: "claude",
      id,
      project: projectName(cwd),
      cwd,
      title: pickTitle(userTexts),
      started_at: first,
      updated_at: last,
      turns: turns.length,
      models: [...models],
      tokens,
      file,
    },
  };
}
