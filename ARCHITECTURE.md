# iris-harness Architecture

## What iris-harness is

A real agent orchestration harness for HelloSushi Platform:

- persists runs and phases in local JSON state;
- reads/writes Engram memory;
- reads Gentle-AI SDD state;
- creates git worktrees per nested repo (`api/`, `admin/`, `pwa/`);
- spawns OpenCode agents inside those worktrees via `termctrl`;
- records verification commands.

## What Gentle-AI is

Gentle-AI is an **ecosystem configurator**: it installs/configures AI agents
(Claude, OpenCode, Cursor, Kimi, Pi, etc.) with skills, personas, MCP servers,
and SDD prompts. It does **not** execute code or orchestrate runs.

Its SDD engine is a **state machine reader**: it scans `openspec/changes/<change>/`
and returns `next_recommended` based on which artifacts exist
(`proposal.md`, `specs/**/spec.md`, `design.md`, `tasks.md`,
`apply-progress.md`, `verify-report.md`).

## How they fit together

```
┌─────────────────────────────────────────────────────────────────┐
│                         iris-harness                             │
│  runs • phases • memory • worktrees • agents • verification      │
├─────────────────────────────────────────────────────────────────┤
│  SDD adapter        │  reads Gentle-AI sdd-status / sdd-continue │
│  Engram adapter     │  persists memory                           │
│  Git adapter        │  worktrees per nested repo                 │
│  termctrl adapter   │  spawns/stops OpenCode agents              │
├─────────────────────────────────────────────────────────────────┤
│  OpenCode plugin    │  exposes tools: iris_*                     │
└─────────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     ▼                     ▼
   Gentle-AI CLI          Engram :7437           termctrl
   (sdd-status,           (memory)               (agent PTYs)
    skill-registry)
```

## SDD lifecycle wiring

The harness maps Gentle-AI artifact state to its own phase model:

| Gentle-AI `nextRecommended` | Harness next | Harness phase |
|----------------------------|--------------|---------------|
| `sdd-new`                  | `sdd-new`    | `discovery`   |
| `select-change`            | `select-change` | `discovery` |
| `resolve-blockers`         | `propose`/`spec`/`design`/`tasks` | `planning` |
| `apply`                    | `coding`     | `coding`      |
| `verify`                   | `verify`     | `verify`      |
| `archive`                  | `archive`    | `archive`     |

`iris_sdd_new` scaffolds a change and completes `discovery`.
`iris_sdd_sync` reads `sdd-status`, advances the run phase, and stores the
snapshot in Engram memory.

## Skill registry

`iris_skill_registry_refresh` calls `gentle-ai skill-registry refresh`.
This scans project/user skill directories and writes `.atl/skill-registry.md`.
The registry is consumed by the orchestrator when choosing which skills to load
for subagents.

## Why TypeScript/Effect instead of forking Gentle-AI to Go

1. OpenCode plugins must be JavaScript/TypeScript.
2. Gentle-AI packages are all `internal/`, so importing them as a library
   requires a fork + refactor to `pkg/`.
3. Effect v4 gives typed errors, concurrency, and deep seams (Git, termctrl,
   Engram) out of the box.
4. The value of Gentle-AI is the installed skills and SDD state reader, not
   reimplementing them.

## Configuration

In `opencode.json`:

```json
{
  "plugin": ["./.opencode/plugins/iris-harness/plugins/opencode.js"],
  "permission": {
    "iris_harness_start": "allow",
    "iris_harness_get": "allow",
    "iris_harness_phase": "allow",
    "iris_harness_memory": "allow",
    "iris_harness_verify": "allow",
    "iris_sdd_new": "allow",
    "iris_sdd_sync": "allow",
    "iris_sdd_status": "allow",
    "iris_sdd_continue": "allow",
    "iris_worktree_create": "allow",
    "iris_worktree_spawn": "allow",
    "iris_worktree_stop": "allow",
    "iris_worktree_commit": "allow",
    "iris_worktree_merge": "allow",
    "iris_worktree_remove": "allow",
    "iris_engram_health": "allow",
    "iris_engram_save": "allow",
    "iris_gentle_ai_health": "allow",
    "iris_skill_registry_refresh": "allow"
  }
}
```

## Run state location

`~/.local/share/opencode/iris-harness/runs/<run-id>.json`
