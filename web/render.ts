/** Pure string functions: everything is escaped first, then a small Markdown subset is applied. */
export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function inline(s: string): string {
  return s.replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
}

/** Escape-first Markdown subset: fenced code, headings, bullet lists, inline code, bold. No links, no raw HTML. */
export function markdown(src: string): string {
  const out: string[] = [];
  const parts = esc(src).split(/```[^\n]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      out.push(`<pre>${part}</pre>`);
      return;
    }
    let list = false;
    for (const line of part.split("\n")) {
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      if (bullet) {
        if (!list) out.push("<ul>");
        list = true;
        out.push(`<li>${inline(bullet[1] as string)}</li>`);
        continue;
      }
      if (list) {
        out.push("</ul>");
        list = false;
      }
      const h = /^(#{1,4})\s+(.*)$/.exec(line);
      if (h) out.push(`<h${(h[1] as string).length + 2}>${inline(h[2] as string)}</h${(h[1] as string).length + 2}>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    if (list) out.push("</ul>");
  });
  return out.join("");
}

export function diff(oldText: string, newText: string): string {
  const rows = [...oldText.split("\n").map((l) => `<div class="del">- ${esc(l)}</div>`), ...newText.split("\n").map((l) => `<div class="add">+ ${esc(l)}</div>`)];
  return `<div class="diff">${rows.join("")}</div>`;
}

export interface BlockLike {
  kind: string;
  text?: string;
  name?: string;
  id?: string;
  input?: Record<string, unknown>;
  isError?: boolean;
  note?: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function toolCard(name: string, input: Record<string, unknown>): string {
  const file = str(input.file_path ?? input.path);
  let body: string;
  if ((name === "Edit" || name === "MultiEdit") && (input.old_string !== undefined || input.new_string !== undefined)) body = diff(str(input.old_string), str(input.new_string));
  else if (name === "Write" && input.content !== undefined) body = diff("", str(input.content));
  else body = `<pre>${esc(JSON.stringify(input, null, 2))}</pre>`;
  return `<details><summary>🔧 ${esc(name)}${file ? ` ${esc(file)}` : ""}</summary>${body}</details>`;
}

export function block(b: BlockLike): string {
  switch (b.kind) {
    case "text":
      return markdown(b.text ?? "");
    case "thinking":
      return `<details><summary>thinking</summary>${markdown(b.text ?? "")}</details>`;
    case "tool_call":
      return toolCard(b.name ?? "tool", b.input ?? {});
    case "tool_result":
      return `<details><summary>${b.isError ? "⚠ error result" : "result"} (${(b.text ?? "").length.toLocaleString()} chars)</summary><pre>${esc((b.text ?? "").slice(0, 20000))}</pre></details>`;
    default:
      return `<p class="meta">${esc(b.note ?? "attachment")}</p>`;
  }
}

export interface TurnLike {
  role: string;
  at: string;
  sidechain: boolean;
  blocks: BlockLike[];
}

export const turn = (t: TurnLike): string => `<div class="turn ${t.role === "user" ? "user" : "assistant"}${t.sidechain ? " side" : ""}"><div class="role">${esc(t.role)}${t.sidechain ? " (subagent)" : ""} <span class="meta">${esc(t.at)}</span></div>${t.blocks.map(block).join("")}</div>`;
