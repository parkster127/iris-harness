// src/adapters/gentle-ai/cli.ts
// Native CLI wrapper for Gentle-AI SDD and registry

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import type { HarnessError } from "../../core/types.js"

const execFile = util.promisify(cp.execFile)

export interface SddStatus {
  readonly schemaName: string
  readonly changeName: string | null
  readonly artifactStore: string
  readonly planningHome: { readonly mode: string; readonly path: string }
  readonly summary: {
    readonly apply: string
    readonly verify: string
    readonly archive: string
    readonly tasks: string
  }
  readonly artifactPaths: {
    readonly proposal: ReadonlyArray<string>
    readonly specs: ReadonlyArray<string>
    readonly design: ReadonlyArray<string>
    readonly tasks: ReadonlyArray<string>
    readonly applyProgress: ReadonlyArray<string>
    readonly verifyReport: ReadonlyArray<string>
  }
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

export const sddStatus = (
  planningHome: string,
  change?: string,
): Effect.Effect<SddStatus, HarnessError> =>
  runGentleAi([
    "sdd-status",
    ...(change ? [change] : []),
    "--planning-home",
    planningHome,
    "--json",
  ]).pipe(Effect.map(({ stdout }) => JSON.parse(extractJson(stdout)) as SddStatus))

export const sddContinue = (
  planningHome: string,
  change?: string,
): Effect.Effect<SddContinue, HarnessError> =>
  runGentleAi([
    "sdd-continue",
    ...(change ? [change] : []),
    "--planning-home",
    planningHome,
    "--json",
  ]).pipe(Effect.map(({ stdout }) => JSON.parse(extractJson(stdout)) as SddContinue))

export const refreshSkillRegistry = (directory: string): Effect.Effect<void, HarnessError> =>
  runGentleAi(["skill-registry", "refresh", "--quiet", "--no-gitignore", "--cwd", directory]).pipe(
    Effect.map(() => void 0),
  )

export const health = (): Effect.Effect<boolean, never> =>
  Effect.tryPromise({
    try: async () => {
      await execFile("gentle-ai", ["--version"], { timeout: 2000 })
      return true
    },
    catch: () => false,
  }).pipe(Effect.orElseSucceed(() => false))
