// src/core/state.ts
// Local JSON state store for runs

import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as os from "node:os"
import type { Phase, PhaseState, PhaseStatus, Run, WorkspaceLayout } from "./types.js"

const STATE_DIR = path.join(os.homedir(), ".local", "share", "opencode", "iris-harness", "runs")

const runPath = (runId: string): string => path.join(STATE_DIR, `${runId}.json`)

export const ensureStateDir = async (): Promise<void> => {
  await fs.mkdir(STATE_DIR, { recursive: true })
}

export const loadRun = async (runId: string): Promise<Run | null> => {
  try {
    const raw = await fs.readFile(runPath(runId), "utf-8")
    return JSON.parse(raw) as Run
  } catch {
    return null
  }
}

export const saveRun = async (run: Run): Promise<void> => {
  await ensureStateDir()
  await fs.writeFile(runPath(run.runId), JSON.stringify(run, null, 2))
}

const makePhase = (name: Phase): PhaseState => ({
  name,
  status: "pending",
  artifacts: [],
})

const allPhases: ReadonlyArray<Phase> = [
  "discovery",
  "research",
  "planning",
  "coding",
  "verify",
  "review",
  "fix",
  "archive",
  "complete",
]

export const createRun = (
  runId: string,
  project: string,
  title: string,
  projectRoot: string,
  layout: WorkspaceLayout,
): Run => ({
  runId,
  project,
  title,
  projectRoot,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  phases: allPhases.map(makePhase),
  currentPhase: "discovery",
  memory: [],
  context: [],
  worktrees: [],
  layout,
})

export const updatePhaseInRun = (
  run: Run,
  phase: Phase,
  status: PhaseStatus,
  error?: string,
): Run => {
  const now = new Date().toISOString()
  const phases = run.phases.map((p) => {
    if (p.name !== phase) return p
    return {
      ...p,
      status,
      startedAt: p.startedAt ?? (status === "in_progress" ? now : undefined),
      completedAt: status === "completed" || status === "failed" ? now : p.completedAt,
      error,
    }
  })
  return {
    ...run,
    phases,
    currentPhase: phase,
    updatedAt: now,
  }
}
