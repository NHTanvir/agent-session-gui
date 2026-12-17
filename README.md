# agent-session-gui: browse, search and resume Claude Code and Codex CLI sessions in your browser

```
npx agent-session-gui                 # http://127.0.0.1:7777/?token=...  (printed; opens your browser)
ssh -L 7777:127.0.0.1:7777 host       # to use it on a remote machine, then run the command there
```

- **Runs where the sessions are.** A local web server on 127.0.0.1 with a one-time token (cookie, `HttpOnly`, `SameSite=Strict`) and a Host-header check against DNS rebinding. `--allow-remote` is explicit and warned about.
- **Zero runtime dependencies**, plain Node 22+. No desktop wrapper, no Rust, no CDNs; the CSP is `default-src 'self'` and the client has no inline script.
- **Two agents.** Claude Code (`~/.claude/projects/**/*.jsonl`, `CLAUDE_CONFIG_DIR`, subagent turns shown nested) and Codex CLI (`~/.codex/sessions/**/rollout-*.jsonl`, `CODEX_HOME`).
- **Resume without spawning.** The page shows `cd '<cwd>' && claude --resume <id>` (or `codex resume <id>`) to copy into your own terminal, so PATH and environment are yours.
- **Readable.** rem-based CSS, light/dark from the OS, 100 turns per page, tool calls collapsed, `Edit`/`Write` shown as diffs, transcript text HTML-escaped before a small Markdown subset.
- **Token sums, no prices.** Per session: input, output, cache read, cache write, taken from what the transcript records.

Search is a case-insensitive substring match over the first 400 KB of each session's text. Sessions are re-read only when their size or mtime changes.

Exit codes: 0 stopped, 2 usage error, 3 port in use (suggests `--port`).

## Limits

- Not checked against a browser yet; the UI code is type-checked and bundled only.
- Gemini CLI is not supported until its session files are recorded.
- Claude subagent files in `subagents/` are skipped; sidechain turns are shown only when they are inside the main transcript.

MIT licensed.
