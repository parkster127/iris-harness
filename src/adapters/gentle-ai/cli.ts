// src/adapters/gentle-ai/cli.ts
// Native CLI wrapper for Gentle-AI SDD and registry

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import type { HarnessError } from "../../core/types.js"

const execFile = util.promisify(cp.execFile)

export type ArtifactState = "missing" | "partial" | "done"
export type DependencyState = "blocked" | "ready" | "all_done"
export type ApplyState = "blocked" | "ready" | "all_done"

export interface SddStatus {
  readonly schemaName: string
  readonly schemaVersion: number
  readonly changeName: string | null
  readonly artifactStore: "openspec" | "none"
  readonly planningHome: { readonly mode: string; readonly path: string }
  readonly changeRoot: string | null
  readonly artifactPaths: {
    readonly proposal: ReadonlyArray<string> | null
    readonly specs: ReadonlyArray<string> | null
    readonly design: ReadonlyArray<string> | null
    readonly tasks: ReadonlyArray<string> | null
    readonly applyProgress: ReadonlyArray<string> | null
    readonly verifyReport: ReadonlyArray<string> | null
  }
  readonly contextFiles: {
    readonly proposal: ReadonlyArray<string> | null
    readonly specs: ReadonlyArray<string> | null
    readonly design: ReadonlyArray<string> | null
    readonly tasks: ReadonlyArray<string> | null
    readonly applyProgress: ReadonlyArray<string> | null
    readonly verifyReport: ReadonlyArray<string> | null
  }
  readonly artifacts: {
    readonly proposal: ArtifactState
    readonly specs: ArtifactState
    readonly design: ArtifactState
    readonly tasks: ArtifactState
    readonly applyProgress: ArtifactState
    readonly verifyReport: ArtifactState
  }
  readonly taskProgress: {
    readonly total: number
    readonly completed: number
    readonly pending: number
    readonly allComplete: boolean
  }
  readonly dependencies: {
    readonly proposal: DependencyState
    readonly specs: DependencyState
    readonly design: DependencyState
    readonly tasks: DependencyState
    readonly apply: DependencyState
    readonly verify: DependencyState
    readonly archive: DependencyState
  }
  readonly applyState: ApplyState
  readonly actionContext: {
    readonly mode: string
    readonly workspaceRoot: string
    readonly allowedEditRoots: ReadonlyArray<string>
  }
  readonly relationships: {
    readonly dependsOn: ReadonlyArray<string>
    readonly supersedes: ReadonlyArray<string>
    readonly amends: ReadonlyArray<string>
    readonly conflictsWith: ReadonlyArray<string>
    readonly sameDomainActiveChanges: ReadonlyArray<string>
  }
  readonly phaseInstructions?: {
    readonly apply: ReadonlyArray<string>
    readonly verify: ReadonlyArray<string>
    readonly archive: ReadonlyArray<string>
  }
  readonly nextRecommended: string
  readonly blockedReasons: ReadonlyArray<string>
}

export interface SddContinue {
  readonly next: string
  readonly change: string | null
  readonly dispatcher?: string
}

const runGentleAi = (
  args: ReadonlyArray<string>,
): Effect.Effect<{ stdout: string; stderr: string }, HarnessError> =>
  Effect.tryPromise({
    try: async () => {
      const { stdout, stderr } = await execFile("gentle-ai", [...args], {
        timeout: 30_000,
        env: { ...process.env, FORCE_COLOR: "0" },
      })
      return { stdout, stderr }
    },
    catch: (e) => ({
      _tag: "GentleAiUnavailable" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

const extractJson = (stdout: string): string => {
  const idx = stdout.indexOf("{")
  return idx >= 0 ? stdout.slice(idx) : stdout
}

// Gentle-AI sdd-status resolves the workspace root from cwd, not from
// PLANNING_HOME. We pass --cwd pointing at the project root so it finds
// openspec/ regardless of the harness process cwd.
const sddArgs = (
  planningHome: string,
  change?: string,
): { cwd: string; args: string[] } => {
  const cwd = path.dirname(path.resolve(planningHome))
  const args = ["sdd-status", "--cwd", cwd]
  if (change) args.push(change)
  args.push("--json")
  return { cwd, args }
}

export const sddStatus = (
  planningHome: string,
  change?: string,
): Effect.Effect<SddStatus, HarnessError> => {
  const { args } = sddArgs(planningHome, change)
  return runGentleAi(args).pipe(
    Effect.map(({ stdout }) => JSON.parse(extractJson(stdout)) as SddStatus),
  )
}

export const sddContinue = (
  planningHome: string,
  change?: string,
): Effect.Effect<SddContinue, HarnessError> => {
  const cwd = path.dirname(path.resolve(planningHome))
  const args = ["sdd-continue", "--cwd", cwd]
  if (change) args.push(change)
  args.push("--json")
  return runGentleAi(args).pipe(
    Effect.map(({ stdout }) => JSON.parse(extractJson(stdout)) as SddContinue),
  )
}

// Gentle-AI has no native CLI command to create a change. The orchestrator prompt
// handles `/sdd-new` by delegating to sdd-explore + sdd-propose. We provide a
// deterministic scaffold here so harness tools can start a change without waiting
// for an LLM decision.
export const sddNew = (
  planningHome: string,
  changeName: string,
): Effect.Effect<{ changeRoot: string; scaffolded: boolean }, HarnessError> =>
  Effect.gen(function* () {
    const workspaceRoot = path.dirname(path.resolve(planningHome))
    const changeRoot = path.join(planningHome, "changes", changeName)

    yield* Effect.tryPromise({
      try: async () => {
        await fs.mkdir(changeRoot, { recursive: true })
        await fs.mkdir(path.join(changeRoot, "specs"), { recursive: true })

        const proposalPath = path.join(changeRoot, "proposal.md")
        try {
          await fs.access(proposalPath)
          return { changeRoot, scaffolded: false }
        } catch {
          // continue scaffolding
        }

        const scaffold = `# Proposal: ${changeName}

## Intent

(Describe the problem this change solves and why it needs to happen.)

## Context

- Change: ${changeName}
- Date: ${new Date().toISOString().split("T")[0]}

## Scope

### In Scope
- (What this change will deliver)

### Out of Scope
- (What is explicitly excluded)

## Capabilities

### New Capabilities
- (New features or behaviors)

## Risks & Rollback

(Identify risks and rollback strategy.)

---
<!-- Generated by iris-harness sddNew. The explore/propose phase will fill this in. -->
`
        await fs.writeFile(proposalPath, scaffold, "utf-8")
        return { changeRoot, scaffolded: true }
      },
      catch: (e) => ({
        _tag: "GentleAiUnavailable" as const,
        message: e instanceof Error ? e.message : String(e),
      }),
    })

    return { changeRoot, scaffolded: true }
  })

export interface SkillRegistryResult {
  readonly regenerated: boolean
  readonly skillCount: number
  readonly reason: string
  readonly registry: string
  readonly cache: string
}

export const refreshSkillRegistry = (
  directory: string,
): Effect.Effect<SkillRegistryResult, HarnessError> =>
  runGentleAi([
    "skill-registry",
    "refresh",
    "--quiet",
    "--no-gitignore",
    "--cwd",
    directory,
  ]).pipe(
    Effect.map(() => ({
      regenerated: true,
      skillCount: 0,
      reason: "cli-invoked",
      registry: path.join(directory, ".atl", "skill-registry.md"),
      cache: path.join(directory, ".atl", ".skill-registry.cache.json"),
    })),
  )

export const health = (): Effect.Effect<boolean, never> =>
  Effect.tryPromise({
    try: async () => {
      await execFile("gentle-ai", ["--version"], { timeout: 2000 })
      return true
    },
    catch: () => false,
  }).pipe(Effect.orElseSucceed(() => false))
