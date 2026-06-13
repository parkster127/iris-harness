import { describe, it, expect } from "vitest"
import { Effect } from "effect"
import { makeHarness } from "../../core/harness.js"

const TEST_PROJECT = "hellosushi-platform"
const TEST_ROOT = "/Users/martin/Dev/fullstack/hellosushi-platform"

describe("iris-harness phase status e2e", () => {
  it(
    "creates a worktree, spawns a termctrl agent, and polls phase status",
    async () => {
      const harness = makeHarness()
      const changeName = `e2e-phase-status-${Date.now()}`

      const run = await Effect.runPromise(
        harness.startRun(TEST_PROJECT, `E2E ${changeName}`, TEST_ROOT),
      )
      expect(run.layout.mode).toBe("workspace")
      expect(run.layout.repos.some((r) => r.name === "api")).toBe(true)

      const worktree = await Effect.runPromise(
        harness.createWorktree(
          run.runId,
          "api",
          `iris/e2e/${Date.now()}`,
          'Run "echo hello from iris-harness" and report the result.',
        ),
      )
      expect(worktree.repo).toBe("api")
      expect(worktree.status).toBe("pending")

      const running = await Effect.runPromise(harness.spawnAgent(run.runId, worktree.id))
      expect(running.status).toBe("running")

      // Give termctrl a moment to register the session.
      await new Promise((r) => setTimeout(r, 3000))

      const status = await Effect.runPromise(harness.phaseStatus(run.runId, worktree.id))
      expect(status.runId).toBe(run.runId)
      expect(status.worktrees).toHaveLength(1)

      const wt = status.worktrees[0]
      expect(wt).toBeDefined()
      expect(wt?.id).toBe(worktree.id)
      expect(wt?.termctrlStatus).toBe("running")
      expect(typeof wt?.snapshot).toBe("string")
      expect(wt?.snapshot?.length).toBeGreaterThan(0)

      // Cleanup
      await Effect.runPromise(harness.stopAgent(run.runId, worktree.id))
      await Effect.runPromise(harness.removeWorktree(run.runId, worktree.id))
    },
    120_000,
  )
})
