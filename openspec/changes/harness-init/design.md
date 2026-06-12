# Design: iris-harness

## Architecture

Effect v4 services with explicit error types. State stored in `~/.local/share/opencode/iris-harness/runs/`.

## Adapters

- Engram: fetch to `http://127.0.0.1:7437`
- Gentle-AI: execFile of `gentle-ai` CLI
- OpenCode: plugin exposing tools

## Error handling

All external calls return `HarnessError` union. No silent stubbing.
