// src/core/harness.ts
// Effect-based harness implementation

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import * as path from "node:path"
import * as fs from "node:fs"
import * as Engram from "../adapters/engram/client.js"
import * as GitWorktree from "../adapters/worktree/git.js"
import * as RepoDiscover from "../adapters/worktree/discover.js"
import * as WorkspaceLayout from "../adapters/workspace/layout.js"
import * as Termctrl from "../adapters/termctrl/spawn.js"
import * as GentleAI from "../adapters/gentle-ai/cli.js"
import * as SkillRegistry from "../adapters/skills/registry.js"
import * as SDD from "../sdd/dispatcher.js"
import * as State from "./state.js"
import type {
  Harness,
  HarnessError,
  MemoryEntry,
  Phase,
  PhaseStatus,
  Run,
  SddNewResult,
  SddSyncResult,
  SkillEntry,
  VerificationResult,
  WorktreeEntry,
} from "./types.js"
import { generateId, now } from "./utils.js"

const exec = util.promisify(cp.exec)

const ignoreError = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A | void, never> =>
  effect.pipe(Effect.orElseSucceed(() => void 0))

const saveRun = (run: Run)=>
  Effect.tryPromise({
    try: () => State.saveRun(run),
    catch: (e) => ({
      _tag: "EngramUnavailable" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

const harnessGetRun = (runId: string)=>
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

const updatePhaseInternal = (
  runId: string,
  phase: Phase,
  status: PhaseStatus,
  error?: string,
)=>
  Effect.gen(function* () {
    const run = yield* harnessGetRun(runId)
    const updated = State.updatePhaseInRun(run, phase, status, error)
    yield* saveRun(updated)
    return updated
  })

const addMemoryInternal = (
  runId: string,
  entry: Omit<MemoryEntry, "id" | "timestamp">,
)=>
  Effect.gen(function* () {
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
    yield* saveRun(updated)
    return updated
  })

export class HarnessLive implements Harness {
  startRun(
    project: string,
    title: string,
    projectRoot: string,
  ): Effect.Effect<Run, HarnessError> {
    return Effect.gen(function* () {
      const runId = generateId()
      const layout = yield* WorkspaceLayout.detectLayout(projectRoot)
      const run = State.createRun(runId, project, title, projectRoot, layout)
      yield* saveRun(run)
      yield* addMemoryInternal(runId, {
        title: "Run started",
        content: `mode=${layout.mode}, repos=${layout.repos.map((r) => r.name).join(", ")}, hasOpenSpec=${layout.hasOpenSpec}`,
        phase: "discovery",
        source: "harness",
      })
      return run
    })
  }

  getRun(runId: string): Effect.Effect<Run, HarnessError> {
    return harnessGetRun(runId)
  }

  updatePhase(
    runId: string,
    phase: Phase,
    status: PhaseStatus,
    error?: string,
  ): Effect.Effect<Run, HarnessError> {
    return updatePhaseInternal(runId, phase, status, error)
  }

  addMemory(
    runId: string,
    entry: Omit<MemoryEntry, "id" | "timestamp">,
  ): Effect.Effect<Run, HarnessError> {
    return addMemoryInternal(runId, entry)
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
      yield* saveRun(updated)
      return updated
    })
  }

  sddNew(runId: string, changeName: string): Effect.Effect<SddNewResult, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const planningHome = path.join(run.projectRoot, "openspec")
      const result = yield* GentleAI.sddNew(planningHome, changeName)

      yield* updatePhaseInternal(runId, "discovery", "completed")
      yield* addMemoryInternal(runId, {
        title: `Created SDD change: ${changeName}`,
        content: `Scaffolded OpenSpec change at ${result.changeRoot}.`,
        phase: "discovery",
        source: "gentle-ai",
      })

      return { changeName, changeRoot: result.changeRoot, scaffolded: result.scaffolded }
    })
  }

  sddSync(runId: string, changeName?: string): Effect.Effect<SddSyncResult, HarnessError> {
    return sddSyncInternal(runId, changeName)
  }

  refreshSkillRegistry(
    runId: string,
    directory?: string,
  ): Effect.Effect<{ registryPath: string; skillCount: number; regenerated: boolean }, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const cwd = directory ?? run.projectRoot
      const result = yield* SkillRegistry.refresh({ cwd, includeSdd: true })

      yield* addMemoryInternal(runId, {
        title: "Skill registry refreshed",
        content: `cwd=${cwd}, skills=${result.entries.length}, regenerated=${result.regenerated}, path=${result.registryPath}`,
        phase: "discovery",
        source: "harness",
      })

      return {
        registryPath: result.registryPath,
        skillCount: result.entries.length,
        regenerated: result.regenerated,
      }
    })
  }

  runPhase(
    runId: string,
    changeName?: string,
    repoName?: string,
  ): Effect.Effect<
    {
      phase: Phase
      next: string
      worktreeId?: string
      agentId?: string
      repo?: string
      skills: ReadonlyArray<SkillEntry>
    },
    HarnessError
  > {
    return runPhaseInternal(runId, changeName, repoName)
  }

  createWorktree(
    runId: string,
    repo: string,
    branch: string,
    task: string,
    baseBranch?: string,
  ): Effect.Effect<WorktreeEntry, HarnessError> {
    return createWorktreeInternal(runId, repo, branch, task, baseBranch)
  }

  spawnAgent(runId: string, worktreeId: string): Effect.Effect<WorktreeEntry, HarnessError> {
    return spawnAgentInternal(runId, worktreeId)
  }

  stopAgent(runId: string, worktreeId: string): Effect.Effect<WorktreeEntry, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const worktree = run.worktrees.find((w) => w.id === worktreeId)
      if (!worktree) {
        return yield* Effect.fail({
          _tag: "WorktreeError" as const,
          message: `Worktree ${worktreeId} not found`,
        })
      }

      yield* Termctrl.stopAgent(worktree.agentId)

      const updatedWorktree: WorktreeEntry = { ...worktree, status: "completed" }
      const updated: Run = {
        ...run,
        worktrees: run.worktrees.map((w) => (w.id === worktreeId ? updatedWorktree : w)),
        updatedAt: now(),
      }
      yield* saveRun(updated)
      return updatedWorktree
    })
  }

  commitWorktree(
    runId: string,
    worktreeId: string,
    message: string,
  ): Effect.Effect<WorktreeEntry, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const worktree = run.worktrees.find((w) => w.id === worktreeId)
      if (!worktree) {
        return yield* Effect.fail({
          _tag: "WorktreeError" as const,
          message: `Worktree ${worktreeId} not found`,
        })
      }

      yield* GitWorktree.commitWorktree(run.projectRoot, worktree.repo, worktree.path, message)

      const updated: Run = {
        ...run,
        updatedAt: now(),
      }
      yield* saveRun(updated)
      return worktree
    })
  }

  mergeWorktree(
    runId: string,
    worktreeId: string,
    targetBranch: string,
  ): Effect.Effect<WorktreeEntry, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const worktree = run.worktrees.find((w) => w.id === worktreeId)
      if (!worktree) {
        return yield* Effect.fail({
          _tag: "WorktreeError" as const,
          message: `Worktree ${worktreeId} not found`,
        })
      }

      yield* GitWorktree.mergeWorktree(
        run.projectRoot,
        worktree.repo,
        worktree.branch,
        targetBranch,
      )

      const updatedWorktree: WorktreeEntry = { ...worktree, status: "merged" }
      const updated: Run = {
        ...run,
        worktrees: run.worktrees.map((w) => (w.id === worktreeId ? updatedWorktree : w)),
        updatedAt: now(),
      }
      yield* saveRun(updated)
      return updatedWorktree
    })
  }

  removeWorktree(runId: string, worktreeId: string): Effect.Effect<void, HarnessError> {
    return Effect.gen(function* () {
      const run = yield* harnessGetRun(runId)
      const worktree = run.worktrees.find((w) => w.id === worktreeId)
      if (!worktree) {
        return yield* Effect.fail({
          _tag: "WorktreeError" as const,
          message: `Worktree ${worktreeId} not found`,
        })
      }

      yield* ignoreError(Termctrl.stopAgent(worktree.agentId))
      yield* GitWorktree.removeWorktree(run.projectRoot, worktree.repo, worktree.path)

      const updated: Run = {
        ...run,
        worktrees: run.worktrees.filter((w) => w.id !== worktreeId),
        updatedAt: now(),
      }
      yield* saveRun(updated)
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

  phaseStatus(
    runId: string,
    worktreeId?: string,
  ): Effect.Effect<
    {
      runId: string
      phase: Phase
      phaseStatus: PhaseStatus
      worktrees: ReadonlyArray<{
        id: string
        repo: string
        branch: string
        status: string
        agentId: string
        termctrlStatus?: "running" | "stopped" | "unknown"
        snapshot?: string
      }>
    },
    HarnessError
  > {
    return phaseStatusInternal(runId, worktreeId)
  }
}

export const makeHarness = (): Harness => new HarnessLive()


const sddSyncInternal = (
  runId: string,
  changeName?: string,
): Effect.Effect<SddSyncResult, HarnessError> =>
  Effect.gen(function* () {
    const run = yield* harnessGetRun(runId)
    const planningHome = path.join(run.projectRoot, "openspec")
    const dispatch = yield* SDD.dispatch(planningHome, changeName)
    const phase = SDD.sddNextToPhase(dispatch.next)

    // Advance run phase to match SDD state.
    const currentPhase = run.phases.find((p) => p.name === run.currentPhase)
    if (currentPhase && currentPhase.status === "in_progress" && currentPhase.name !== phase) {
      yield* updatePhaseInternal(runId, currentPhase.name, "completed")
    }
    yield* updatePhaseInternal(runId, phase, "in_progress")

    // Persist the SDD snapshot as memory.
    yield* addMemoryInternal(runId, {
      title: `SDD sync: ${dispatch.next}`,
      content: `change=${dispatch.change ?? "none"}, next=${dispatch.next}, blocked=${JSON.stringify(dispatch.details.blockedReasons)}`,
      phase,
      source: "gentle-ai",
    })

    return {
      change: dispatch.change,
      next: dispatch.next,
      phase,
      phaseStatus: "in_progress",
      blockedReasons: dispatch.details.blockedReasons,
    }
  })

const createWorktreeInternal = (
  runId: string,
  repo: string,
  branch: string,
  task: string,
  baseBranch?: string,
): Effect.Effect<WorktreeEntry, HarnessError> =>
  Effect.gen(function* () {
    const run = yield* harnessGetRun(runId)
    const worktreeId = generateId()
    const worktreePath = path.join("/private/tmp", "iris-harness", runId, repo, branch)

    yield* GitWorktree.createWorktree(run.projectRoot, repo, branch, worktreePath, baseBranch)

    // Copy opencode.json if exists in project root
    yield* ignoreError(
      Effect.tryPromise({
        try: async () => {
          const opencodeJsonPath = path.join(run.projectRoot, "opencode.json")
          const cfg = await fs.promises.readFile(opencodeJsonPath, "utf-8")
          await fs.promises.writeFile(path.join(worktreePath, "opencode.json"), cfg)
        },
        catch: () => void 0,
      }),
    )

    const worktree: WorktreeEntry = {
      id: worktreeId,
      repo,
      branch,
      path: worktreePath,
      agentId: `agent-${worktreeId}`,
      task,
      status: "pending",
      createdAt: now(),
    }
    const updated: Run = {
      ...run,
      worktrees: [...run.worktrees, worktree],
      updatedAt: now(),
    }
    yield* saveRun(updated)
    return worktree
  })

const spawnAgentInternal = (
  runId: string,
  worktreeId: string,
): Effect.Effect<WorktreeEntry, HarnessError> =>
  Effect.gen(function* () {
    const run = yield* harnessGetRun(runId)
    const worktree = run.worktrees.find((w) => w.id === worktreeId)
    if (!worktree) {
      return yield* Effect.fail({
        _tag: "WorktreeError" as const,
        message: `Worktree ${worktreeId} not found`,
      })
    }

    yield* Termctrl.startAgent(worktree.agentId, worktree.path, worktree.task)

    const updatedWorktree: WorktreeEntry = { ...worktree, status: "running" }
    const updated: Run = {
      ...run,
      worktrees: run.worktrees.map((w) => (w.id === worktreeId ? updatedWorktree : w)),
      updatedAt: now(),
    }
    yield* saveRun(updated)
    return updatedWorktree
  })

const runPhaseInternal = (
  runId: string,
  changeName?: string,
  repoName?: string,
): Effect.Effect<
  {
    phase: Phase
    next: string
    worktreeId?: string
    agentId?: string
    repo?: string
    skills: ReadonlyArray<SkillEntry>
  },
  HarnessError
> =>
  Effect.gen(function* () {
    const run = yield* harnessGetRun(runId)

    // Sync SDD state first.
    const sync = yield* sddSyncInternal(runId, changeName)
    const phase = sync.phase

    // Refresh skill registry natively.
    const registry = yield* SkillRegistry.refresh({ cwd: run.projectRoot, includeSdd: true })
    const skills = SkillRegistry.skillsForPhase(registry.entries, phase)

    // For planning phases, run in project root without a git worktree.
    if (phase === "planning" || phase === "discovery" || phase === "research") {
      return { phase, next: sync.next, skills }
    }

    // Use layout detected at startRun. No hardcoded repo names.
    const repoEntry = WorkspaceLayout.defaultRepo(run.layout, repoName)
    if (!repoEntry) {
      return yield* Effect.fail({
        _tag: "WorktreeError" as const,
        message: `No git repository found under ${run.projectRoot}${repoName ? ` matching "${repoName}"` : ""}`,
      })
    }

    const repo = repoEntry.name
    const branch = `iris/${run.runId}/${phase}`
    const task = buildPhaseTask(phase, skills, changeName ?? sync.change ?? "unknown")
    const worktree = yield* createWorktreeInternal(runId, repo, branch, task)
    const running = yield* spawnAgentInternal(runId, worktree.id)

    return {
      phase,
      next: sync.next,
      worktreeId: worktree.id,
      agentId: running.agentId,
      repo,
      skills,
    }
  })

const phaseStatusInternal = (
  runId: string,
  worktreeId?: string,
): Effect.Effect<
  {
    runId: string
    phase: Phase
    phaseStatus: PhaseStatus
    worktrees: ReadonlyArray<{
      id: string
      repo: string
      branch: string
      status: string
      agentId: string
      termctrlStatus?: "running" | "stopped" | "unknown"
      snapshot?: string
    }>
  },
  HarnessError
> =>
  Effect.gen(function* () {
    const run = yield* harnessGetRun(runId)
    const currentPhase = run.phases.find((p) => p.name === run.currentPhase)

    const agents = yield* Termctrl.listAgents().pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<Termctrl.TermctrlSession>))

    const relevantWorktrees = worktreeId
      ? run.worktrees.filter((w) => w.id === worktreeId)
      : run.worktrees

    const enriched = yield* Effect.forEach(relevantWorktrees, (w) =>
      Effect.gen(function* () {
        const agent = agents.find((a) => a.id === w.agentId)
        const snapshot = agent
          ? yield* Termctrl.showAgent(w.agentId).pipe(Effect.orElseSucceed(() => ""))
          : undefined
        const termctrlStatus: "running" | "stopped" | "unknown" =
          agent?.status ?? (w.status === "running" ? "unknown" : "stopped")
        return {
          id: w.id,
          repo: w.repo,
          branch: w.branch,
          status: w.status,
          agentId: w.agentId,
          termctrlStatus,
          snapshot,
        } as const
      }),
    )

    return {
      runId,
      phase: run.currentPhase,
      phaseStatus: currentPhase?.status ?? "pending",
      worktrees: enriched,
    }
  })

const buildPhaseTask = (
  phase: Phase,
  skills: ReadonlyArray<SkillEntry>,
  changeName: string,
): string => {
  const skillPaths = skills.map((s) => s.path).join("\n")
  return `You are executing the "${phase}" phase for SDD change "${changeName}".

Read these skill files BEFORE doing any work:
${skillPaths || "(no specific skills for this phase)"}

Follow the skill instructions exactly. Do not delegate. Write artifacts to openspec/changes/${changeName}/.
Report completion by updating task checkboxes and, when applicable, creating apply-progress.md or verify-report.md.
`
}
