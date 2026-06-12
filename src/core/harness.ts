// src/core/harness.ts
// Effect-based harness implementation

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import * as Engram from "../adapters/engram/client.js"
import * as State from "./state.js"
import type {
  Harness,
  HarnessError,
  MemoryEntry,
  Phase,
  PhaseStatus,
  Run,
  VerificationResult,
  WorktreeEntry,
} from "./types.js"
import { generateId, now } from "./utils.js"

const exec = util.promisify(cp.exec)

export class HarnessLive implements Harness {
  startRun(project: string, title: string): Effect.Effect<Run, HarnessError> {
    return Effect.gen(function* () {
      const runId = generateId()
      const run = State.createRun(runId, project, title)
      yield* Effect.tryPromise({
        try: () => State.saveRun(run),
        catch: (e) => ({
          _tag: "EngramUnavailable" as const,
          message: e instanceof Error ? e.message : String(e),
        }),
      })
      return run
    })
  }

  getRun(runId: string): Effect.Effect<Run, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* Effect.tryPromise({
        try: () => State.loadRun(runId),
        catch: (e) => ({
          _tag: "EngramUnavailable" as const,
          message: e instanceof Error ? e.message : String(e),
        }),
      })
      if (run === null) {
        return yield* Effect.fail({ _tag: "RunNotFound" as const, runId })
      }
      return run
    })
  }

  updatePhase(
    runId: string,
    phase: Phase,
    status: PhaseStatus,
    error?: string,
  ): Effect.Effect<Run, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const updated = State.updatePhaseInRun(run, phase, status, error)
      yield* Effect.tryPromise({
        try: () => State.saveRun(updated),
        catch: (e) => ({
          _tag: "EngramUnavailable" as const,
          message: e instanceof Error ? e.message : String(e),
        }),
      })
      return updated
    })
  }

  addMemory(
    runId: string,
    entry: Omit<MemoryEntry, "id" | "timestamp">,
  ): Effect.Effect<Run, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)

      if (entry.source === "engram" || entry.source === "harness") {
        yield* Engram.saveObservation({
          title: entry.title,
          content: entry.content,
          project: run.project,
          type: entry.phase,
          topic_key: `iris-harness/${run.project}/${entry.phase}`,
        })
      }

      const memory: MemoryEntry = {
        ...entry,
        id: generateId(),
        timestamp: now(),
      }
      const updated: Run = {
        ...run,
        memory: [...run.memory, memory],
        updatedAt: now(),
      }
      yield* Effect.tryPromise({
        try: () => State.saveRun(updated),
        catch: (e) => ({
          _tag: "EngramUnavailable" as const,
          message: e instanceof Error ? e.message : String(e),
        }),
      })
      return updated
    })
  }

  loadContext(runId: string, project: string): Effect.Effect<Run, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const engramContext = yield* Engram.getContext(project)
      const updated: Run = {
        ...run,
        context: engramContext.map((content) => ({
          source: "engram" as const,
          content,
          timestamp: now(),
        })),
        updatedAt: now(),
      }
      yield* Effect.tryPromise({
        try: () => State.saveRun(updated),
        catch: (e) => ({
          _tag: "EngramUnavailable" as const,
          message: e instanceof Error ? e.message : String(e),
        }),
      })
      return updated
    })
  }

  delegateToWorktree(
    runId: string,
    repo: string,
    branch: string,
    _task: string,
  ): Effect.Effect<WorktreeEntry, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const worktreeId = generateId()
      const worktree: WorktreeEntry = {
        id: worktreeId,
        repo,
        branch,
        path: `/tmp/iris-harness/${runId}/${repo}/${branch}`,
        agentId: `agent-${worktreeId}`,
        status: "pending",
      }
      const updated: Run = {
        ...run,
        worktrees: [...run.worktrees, worktree],
        updatedAt: now(),
      }
      yield* Effect.tryPromise({
        try: () => State.saveRun(updated),
        catch: (e) => ({
          _tag: "EngramUnavailable" as const,
          message: e instanceof Error ? e.message : String(e),
        }),
      })
      return worktree
    })
  }

  verify(runId: string, command: string): Effect.Effect<VerificationResult, HarnessError> {
    return Effect.gen(function* () {
      yield* harnessGetRun(runId)
      const result = yield* Effect.tryPromise({
        try: async () => {
          const { stdout, stderr } = await exec(command)
          return {
            passed: true,
            command,
            stdout,
            stderr,
            exitCode: 0,
          }
        },
        catch: (e) => ({
          _tag: "VerificationFailed" as const,
          command,
          exitCode: e instanceof Error && "code" in e ? (e.code as number) : 1,
        }),
      })
      if (!result.passed) {
        return yield* Effect.fail({
          _tag: "VerificationFailed" as const,
          command,
          exitCode: result.exitCode,
        })
      }
      return result
    })
  }
}

const harnessGetRun = (runId: string): Effect.Effect<Run, HarnessError> =>
  Effect.gen(function* () {
    const run = yield* Effect.tryPromise({
      try: () => State.loadRun(runId),
      catch: (e) => ({
        _tag: "EngramUnavailable" as const,
        message: e instanceof Error ? e.message : String(e),
      }),
    })
    if (run === null) {
      return yield* Effect.fail({ _tag: "RunNotFound" as const, runId })
    }
    return run
  })

export const makeHarness = (): Harness => new HarnessLive()
