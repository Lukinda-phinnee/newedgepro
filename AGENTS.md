# Workspace notes

## Code search: use the Graphify graph first

This repo has a local Graphify code graph at `graphify-out/graph.json`, served in this harness by the `graphify` MCP server (`mcp__graphify__*` tools).

- For "where is X", "what calls Y", "how does Z work" questions, call `query_graph` (start with `token_budget` 800–1500) instead of broad `grep` plus reading whole files.
- `get_node` opens one symbol's file and line; `get_neighbors` lists callers/dependencies; `shortest_path` connects two symbols; `god_nodes` shows the most connected abstractions.
- Fall back to `grep`/`read` when the graph has no node for the concept, or when exact source text is needed.
- Refresh after code changes from the repo root: `graphify extract . --code-only` (or the incremental `graphify update .`). The MCP server reloads `graph.json` automatically; no restart needed.
- The graph is workspace-wide (`newedgepro`), built with `graphify extract . --code-only`; `.graphifyignore` excludes sandbox artifacts.

## Environment

- The Next.js app lives in `trading-journal/` and is read/written like any other directory, but this host's sandbox currently refuses writes there (a pre-existing ACL gap). Prefer escalation when a task genuinely needs to edit inside `trading-journal/`.
