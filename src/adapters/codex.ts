import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { type Block, emptyTokens, type Parsed, pickTitle, projectName, type Turn } from "./types.ts";

type Obj = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  return (Array.isArray(content) ? (content as Obj[]) : [])
    .map((c) => (typeof c.text === "string" ? c.text : ""))
    .join("");
}

export function parseCodex(file: string, text = readFileSync(file, "utf8")): Parsed {
  const turns: Turn[] = [];
  const tokens = emptyTokens();
  const models = new Set<string>();
  const userTexts: string[] = [];
  let cwd = "";
  let id = basename(file, ".jsonl").replace(/^rollout-[\dT:-]+-/, "");
  let first = "";
  let last = "";
  let prev = { input: 0, output: 0, cached: 0 };
  const push = (role: Turn["role"], at: string, b: Block): void => {
    turns.push({ role, at, sidechain: false, blocks: [b] });
  };
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row: Obj;
    try {
      row = JSON.parse(line) as Obj;
    } catch {
      continue;
    }
    const at = typeof row.timestamp === "string" ? row.timestamp : "";
    if (at) {
      first ||= at;
      last = at;
    }
    const p = (row.payload ?? {}) as Obj;
    if (row.type === "session_meta") {
      cwd = String(p.cwd ?? cwd);
      if (typeof p.id === "string") id = p.id;
    } else if (row.type === "turn_context" && typeof p.model === "string") models.add(p.model);
    else if (row.type === "event_msg" && p.type === "token_count") {
      const t = ((p.info ?? {}) as Obj).total_token_usage as Obj | undefined;
      if (t) {
        const cur = {
          input: num(t.input_tokens),
          output: num(t.output_tokens),
          cached: num(t.cached_input_tokens),
        };
        const reset = cur.input < prev.input;
        const d = reset
          ? cur
          : {
              input: cur.input - prev.input,
              output: cur.output - prev.output,
              cached: cur.cached - prev.cached,
            };
        tokens.input += Math.max(0, d.input - d.cached);
        tokens.cache_read += d.cached;
        tokens.output += d.output;
        prev = cur;
      }
    } else if (row.type === "response_item") {
      if (p.type === "message" && (p.role === "user" || p.role === "assistant")) {
        const t = messageText(p.content);
        if (!t) continue;
        if (p.role === "user") userTexts.push(t);
        push(p.role, at, { kind: "text", text: t });
      } else if (p.type === "reasoning") {
        const t = (Array.isArray(p.summary) ? (p.summary as Obj[]) : [])
          .map((s) => String(s.text ?? ""))
          .join("\n");
        if (t) push("assistant", at, { kind: "thinking", text: t });
      } else if (p.type === "function_call") {
        let input: Obj = {};
        try {
          input = JSON.parse(String(p.arguments ?? "{}")) as Obj;
        } catch {
          input = { arguments: String(p.arguments ?? "") };
        }
        push("assistant", at, { kind: "tool_call", id: String(p.call_id), name: String(p.name), input });
      } else if (p.type === "function_call_output") {
        const o = p.output;
        push("user", at, {
          kind: "tool_result",
          id: String(p.call_id),
          text: typeof o === "string" ? o : JSON.stringify(o),
          isError: false,
        });
      }
    }
  }
  return {
    turns,
    summary: {
      agent: "codex",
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
