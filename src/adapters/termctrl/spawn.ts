// src/adapters/termctrl/spawn.ts
// Spawn OpenCode agents in worktrees via termctrl

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import * as fs from "node:fs"
import * as path from "node:path"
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

export interface SpawnOptions {
  readonly agentId: string
  readonly worktreePath: string
  readonly task: string
  readonly model?: string
  readonly env?: Record<string, string>
}

export const startAgent = (
  opts: SpawnOptions,
): Effect.Effect<TermctrlSession, HarnessError> => {
  return Effect.gen(function* () {
    // Write task to file in worktree for reliable delivery (no stdin timing issues)
    const taskFilePath = path.join(opts.worktreePath, ".opencode-task.md")
    yield* Effect.tryPromise({
      try: async () => fs.promises.writeFile(taskFilePath, opts.task, "utf-8").then(() => void 0),
      catch: (e) => ({
        _tag: "WorktreeError" as const,
        message: e instanceof Error ? e.message : String(e),
      }),
    }).pipe(Effect.orElseSucceed(() => void 0))

    // Spawn opencode via termctrl with model in env
    const spawnEnv: NodeJS.ProcessEnv = {
      ...process.env,
      ...(opts.env ?? {}),
      ...(opts.model ? { OPENCODE_MODEL: opts.model } : {}),
    }

    yield* Effect.tryPromise({
      try: () =>
        execFile("termctrl", [
          "start", opts.agentId,
          "--host", "opentui",
          "--cols", "120",
          "--rows", "40",
          "--cwd", opts.worktreePath,
          "--", "sh", "-c",
          `cd ${opts.worktreePath} && opencode`,
        ], { timeout: 30_000, env: spawnEnv }).then(() => void 0),
      catch: (e) => ({
        _tag: "WorktreeError" as const,
        message: e instanceof Error ? e.message : String(e),
      }),
    })

    // Wait for opencode to initialize, then send task
    yield* Effect.sleep("3 seconds")

    const initialPrompt = `Read .opencode-task.md in this directory and execute the instructions. Delete the file when done.`
    yield* runTermctrlStdin(["send", opts.agentId, "--stdin"], initialPrompt)
    yield* runTermctrl(["send", opts.agentId, "enter"])

    return {
      id: opts.agentId,
      worktreePath: opts.worktreePath,
      status: "running" as const,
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
