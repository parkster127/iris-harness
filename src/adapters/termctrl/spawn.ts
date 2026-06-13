// src/adapters/termctrl/spawn.ts
// Spawn OpenCode agents in worktrees via termctrl

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import type { HarnessError } from "../../core/types.js"

const execFile = util.promisify(cp.execFile)

export interface TermctrlSession {
  readonly id: string
  readonly worktreePath: string
  readonly status: "running" | "stopped"
}

interface TermctrlListEntry {
  readonly name: string
  readonly status: {
    readonly state: "running" | "stopped" | string
    readonly exit: number | null
  }
  readonly launch?: {
    readonly cwd?: string
  }
}

const runTermctrl = (
  args: ReadonlyArray<string>,
): Effect.Effect<{ stdout: string; stderr: string }, HarnessError> =>
  Effect.tryPromise({
    try: async () => {
      const result = await execFile("termctrl", [...args], { timeout: 30_000 })
      return { stdout: result.stdout, stderr: result.stderr }
    },
    catch: (e) => ({
      _tag: "WorktreeError" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

const runTermctrlStdin = (
  args: ReadonlyArray<string>,
  input: string,
): Effect.Effect<void, HarnessError> =>
  Effect.tryPromise({
    try: async () => {
      const child = cp.spawn("termctrl", [...args], { stdio: ["pipe", "inherit", "inherit"] })
      return new Promise<void>((resolve, reject) => {
        child.on("error", reject)
        child.on("close", (code) => {
          if (code === 0) resolve()
          else reject(new Error(`termctrl exited with code ${code}`))
        })
        child.stdin.write(input, "utf-8")
        child.stdin.end()
      })
    },
    catch: (e) => ({
      _tag: "WorktreeError" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

export const startAgent = (
  agentId: string,
  worktreePath: string,
  task: string,
): Effect.Effect<TermctrlSession, HarnessError> => {
  return Effect.gen(function* () {
    yield* runTermctrl([
      "start",
      agentId,
      "--host",
      "opentui",
      "--cols",
      "120",
      "--rows",
      "40",
      "--cwd",
      worktreePath,
      "--",
      "sh",
      "-c",
      `cd ${worktreePath} && opencode`,
    ])

    // Wait for opencode to initialize
    yield* Effect.sleep("3 seconds")

    yield* runTermctrlStdin(["send", agentId, "--stdin"], task)
    yield* runTermctrl(["send", agentId, "enter"])

    return {
      id: agentId,
      worktreePath,
      status: "running",
    }
  })
}

export const stopAgent = (agentId: string): Effect.Effect<void, HarnessError> =>
  runTermctrl(["stop", agentId]).pipe(Effect.map(() => void 0))

export const showAgent = (agentId: string): Effect.Effect<string, HarnessError> =>
  runTermctrl(["show", agentId]).pipe(Effect.map(({ stdout }) => stdout))

export const listAgents = (): Effect.Effect<ReadonlyArray<TermctrlSession>, HarnessError> =>
  runTermctrl(["list", "--json"]).pipe(
    Effect.map(({ stdout }) => {
      try {
        const parsed = JSON.parse(stdout) as ReadonlyArray<TermctrlListEntry>
        return parsed.map((entry) => ({
          id: entry.name,
          worktreePath: entry.launch?.cwd ?? "",
          status: entry.status.state === "running" ? "running" : "stopped",
        }))
      } catch {
        return []
      }
    }),
  )

export const sendAgent = (
  agentId: string,
  input: string,
): Effect.Effect<void, HarnessError> =>
  runTermctrlStdin(["send", agentId, "--stdin"], input)
