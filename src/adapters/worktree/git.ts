// src/adapters/worktree/git.ts
// Git worktree lifecycle for nested repos

import { Effect } from "effect"
import * as cp from "node:child_process"
import * as util from "node:util"
import * as path from "node:path"
import * as fs from "node:fs/promises"
import type { HarnessError } from "../../core/types.js"

const execFile = util.promisify(cp.execFile)

export interface WorktreeInfo {
  readonly path: string
  readonly branch: string
  readonly commit: string
  readonly isBare: boolean
}

type MutableWorktreeInfo = {
  -readonly [K in keyof WorktreeInfo]?: WorktreeInfo[K]
}

const repoPath = (projectRoot: string, repo: string): string => {
  // repo may be an absolute path (dynamic discovery) or a relative repo name.
  if (path.isAbsolute(repo)) return repo
  return repo === "root" ? projectRoot : path.join(projectRoot, repo)
}

const runGit = (
  cwd: string,
  args: ReadonlyArray<string>,
): Effect.Effect<{ stdout: string; stderr: string }, HarnessError> =>
  Effect.tryPromise({
    try: async () => {
      const result = await execFile("git", [...args], { cwd, timeout: 30_000 })
      return { stdout: result.stdout, stderr: result.stderr }
    },
    catch: (e) => ({
      _tag: "WorktreeError" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

export const listWorktrees = (
  projectRoot: string,
  repo: string,
): Effect.Effect<ReadonlyArray<WorktreeInfo>, HarnessError> =>
  runGit(repoPath(projectRoot, repo), ["worktree", "list", "--porcelain"]).pipe(
    Effect.map(({ stdout }) => {
      const lines = stdout.split("\n")
      const result: WorktreeInfo[] = []
      let current: MutableWorktreeInfo = {}

      for (const line of lines) {
        if (line.startsWith("worktree ")) {
          if (current.path) result.push(current as WorktreeInfo)
          current = { path: line.slice("worktree ".length).trim() }
        } else if (line.startsWith("HEAD ")) {
          current.commit = line.slice("HEAD ".length).trim()
        } else if (line.startsWith("branch ")) {
          current.branch = line.slice("branch refs/heads/".length).trim()
        } else if (line === "bare") {
          current.isBare = true
        }
      }
      if (current.path) result.push(current as WorktreeInfo)
      return result
    }),
  )

export const createWorktree = (
  projectRoot: string,
  repo: string,
  branch: string,
  worktreePath: string,
  baseBranch?: string,
): Effect.Effect<WorktreeInfo, HarnessError> => {
  const cwd = repoPath(projectRoot, repo)
  const fullPath = path.isAbsolute(worktreePath)
    ? worktreePath
    : path.join(projectRoot, worktreePath)

  return Effect.gen(function* () {
    const branchExists = yield* runGit(cwd, [
      "show-ref",
      "--verify",
      `--quiet refs/heads/${branch}`,
    ]).pipe(
      Effect.match({
        onSuccess: () => true,
        onFailure: () => false,
      }),
    )

    if (!branchExists) {
      const base = baseBranch ?? "HEAD"
      yield* runGit(cwd, ["branch", branch, base])
    }

    const existing = yield* listWorktrees(projectRoot, repo)
    const existingInfo = existing.find((w) => w.path === fullPath)
    if (existingInfo) {
      yield* removeWorktree(projectRoot, repo, fullPath)
    }

    yield* Effect.tryPromise({
      try: async () => {
        await fs.mkdir(path.dirname(fullPath), { recursive: true })
      },
      catch: (e) => ({
        _tag: "WorktreeError" as const,
        message: e instanceof Error ? e.message : String(e),
      }),
    })

    yield* runGit(cwd, ["worktree", "add", fullPath, branch])

    return {
      path: fullPath,
      branch,
      commit: "",
      isBare: false,
    }
  })
}

export const removeWorktree = (
  projectRoot: string,
  repo: string,
  worktreePath: string,
): Effect.Effect<void, HarnessError> => {
  const cwd = repoPath(projectRoot, repo)
  const fullPath = path.isAbsolute(worktreePath)
    ? worktreePath
    : path.join(projectRoot, worktreePath)

  return Effect.gen(function* () {
    yield* runGit(cwd, ["worktree", "remove", "--force", fullPath])
    yield* runGit(cwd, ["worktree", "prune"])
  })
}

export const commitWorktree = (
  projectRoot: string,
  repo: string,
  worktreePath: string,
  message: string,
): Effect.Effect<void, HarnessError> => {
  const fullPath = path.isAbsolute(worktreePath)
    ? worktreePath
    : path.join(projectRoot, worktreePath)

  return Effect.gen(function* () {
    yield* runGit(fullPath, ["add", "-A"])
    yield* runGit(fullPath, ["commit", "-m", message])
  })
}

export const mergeWorktree = (
  projectRoot: string,
  repo: string,
  branch: string,
  targetBranch: string,
): Effect.Effect<void, HarnessError> => {
  const cwd = repoPath(projectRoot, repo)
  return Effect.gen(function* () {
    yield* runGit(cwd, ["checkout", targetBranch])
    yield* runGit(cwd, [
      "merge",
      "--no-ff",
      "-m",
      `Merge ${branch} into ${targetBranch}`,
      branch,
    ])
  })
}
