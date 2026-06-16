// src/plugins/formatters.ts
// Structured response formatters — replace raw JSON.stringify with
// formatted text that includes status, key info, and next-step guidance.

import type { Run, Phase, WorktreeEntry, VerificationResult } from "../core/types.js"

const SEP = "─".repeat(60)

const fmtList = (items: ReadonlyArray<string>): string =>
  items.length === 0 ? "(none)" : items.join(", ")

const fmtWorktree = (w: {
  id: string
  repo: string
  branch: string
  status: string
  agentId: string
  termctrlStatus?: string
  snapshot?: string
}): string => {
  const icon =
    w.status === "running" ? "[running]" :
    w.status === "completed" ? "[done]" :
    w.status === "merged" ? "[merged]" :
    w.status === "failed" ? "[FAILED]" : "[pending]"
  const lines = [`  ${icon} ${w.repo} @ ${w.branch}`]
  lines.push(`    agent: ${w.agentId}`)
  if (w.termctrlStatus) lines.push(`    termctrl: ${w.termctrlStatus}`)
  if (w.snapshot && w.snapshot.length > 0) {
    const lastLines = w.snapshot.split("\n").filter((l) => l.trim()).slice(-3)
    if (lastLines.length > 0) {
      lines.push(`    last screen:`)
      for (const l of lastLines) lines.push(`      ${l.trim().slice(0, 100)}`)
    }
  }
  return lines.join("\n")
}

export const formatStartRun = (run: Run): string => {
  const repos = run.layout.repos.map((r) => r.name)
  return `Run started: ${run.runId}
${SEP}
Phase: ${run.currentPhase} (pending)
Layout: ${run.layout.mode}
Repos: ${fmtList(repos)}
OpenSpec: ${run.layout.hasOpenSpec ? "found" : "not found"}

NEXT: Create an SDD change with:
  iris_sdd_new(run_id="${run.runId}", change_name="your-change")`
}

export const formatGetRun = (run: Run): string => {
  const currentPhase = run.phases.find((p) => p.name === run.currentPhase)
  const worktrees = run.worktrees.length > 0
    ? "\n" + run.worktrees.map((w) => `  ${w.status} ${w.repo} @ ${w.branch} (agent: ${w.agentId})`).join("\n")
    : "  (no worktrees)"
  return `Run: ${run.runId}
${SEP}
Project: ${run.project}
Phase: ${run.currentPhase} (${currentPhase?.status ?? "pending"})
Title: ${run.title}
Memory entries: ${run.memory.length}
Worktrees:
${worktrees}`
}

export const formatUpdatePhase = (run: Run): string => {
  const phase = run.phases.find((p) => p.name === run.currentPhase)
  return `Phase updated: ${run.currentPhase} → ${phase?.status}
${SEP}
Run: ${run.runId}
${phase?.error ? `Error: ${phase.error}` : ""}`
}

export const formatRunPhase = (result: {
  phase: Phase
  next: string
  worktreeId?: string
  agentId?: string
  repo?: string
  skills: ReadonlyArray<{ name: string; path: string }>
}): string => {
  const skillNames = result.skills.map((s) => s.name)
  const lines = [
    `Phase: ${result.phase} (started)`,
    SEP,
  ]
  if (result.repo) lines.push(`Repo: ${result.repo}`)
  if (result.worktreeId) lines.push(`Worktree: ${result.worktreeId}`)
  if (result.agentId) lines.push(`Agent: ${result.agentId} (running via termctrl)`)
  lines.push(`Skills: ${fmtList(skillNames)}`)
  lines.push(`SDD next: ${result.next}`)
  if (result.worktreeId) {
    lines.push("")
    lines.push(`NEXT: Poll status with:`)
    lines.push(`  iris_harness_phase_status(run_id=..., worktree_id="${result.worktreeId}")`)
    lines.push(`Wait ~60s before first poll.`)
  } else {
    lines.push("")
    lines.push(`This phase runs in project root (no worktree needed).`)
    lines.push(`NEXT: Complete the planning work, then call iris_run_phase again.`)
  }
  return lines.join("\n")
}

export const formatPhaseStatus = (result: {
  runId: string
  phase: Phase
  phaseStatus: string
  worktrees: ReadonlyArray<{
    id: string
    repo: string
    branch: string
    status: string
    agentId: string
    termctrlStatus?: string
    snapshot?: string
  }>
}): string => {
  const lines = [
    `Phase: ${result.phase} (${result.phaseStatus})`,
    SEP,
  ]
  if (result.worktrees.length === 0) {
    lines.push("No active worktrees.")
    lines.push("")
    lines.push("This phase runs in project root. Work inline and call iris_run_phase when ready.")
  } else {
    for (const w of result.worktrees) {
      lines.push(fmtWorktree(w))
    }
    lines.push("")
    const anyRunning = result.worktrees.some((w) => w.termctrlStatus === "running")
    const anyStopped = result.worktrees.some((w) => w.termctrlStatus === "stopped")
    if (anyRunning) {
      lines.push("Agent(s) still running. Poll again in ~60s.")
    } else if (anyStopped) {
      lines.push("Agent(s) appear stopped. Check the snapshot above for results.")
      lines.push("If work is done: iris_worktree_commit(run_id=..., worktree_id=..., message=...)")
    }
  }
  return lines.join("\n")
}

export const formatVerify = (result: VerificationResult): string => {
  const icon = result.passed ? "PASSED" : "FAILED"
  const lines = [
    `Verification: ${icon}`,
    SEP,
    `Command: ${result.command}`,
    `Exit code: ${result.exitCode}`,
  ]
  if (result.stdout) {
    const out = result.stdout.split("\n").slice(0, 20).join("\n")
    lines.push(`stdout:\n${out}`)
  }
  if (result.stderr) {
    const err = result.stderr.split("\n").slice(0, 20).join("\n")
    lines.push(`stderr:\n${err}`)
  }
  if (!result.passed) {
    lines.push("")
    lines.push("NEXT: Fix issues and re-run, or call iris_run_phase with phase='fix'.")
  } else {
    lines.push("")
    lines.push("NEXT: Proceed to next phase or commit the worktree.")
  }
  return lines.join("\n")
}

export const formatSddNew = (result: {
  changeName: string
  changeRoot: string
  scaffolded: boolean
}): string => {
  const lines = [
    `SDD change created: ${result.changeName}`,
    SEP,
    `Path: ${result.changeRoot}`,
    `Scaffolded: ${result.scaffolded ? "yes (proposal.md created)" : "no (already existed)"}`,
    "",
    "NEXT: Refresh skills and start planning:",
    `  iris_skill_registry_refresh(run_id=...)`,
    `  iris_run_phase(run_id=..., change="${result.changeName}")`,
  ]
  return lines.join("\n")
}

export const formatMemory = (run: Run): string => {
  const last = run.memory[run.memory.length - 1]
  return `Memory saved: ${last?.title ?? "(unknown)"}
${SEP}
Total entries: ${run.memory.length}
Phase: ${last?.phase ?? "?"}`
}

export const formatSkillRegistry = (result: {
  registryPath: string
  skillCount: number
  regenerated: boolean
}): string => {
  return `Skill registry ${result.regenerated ? "refreshed" : "cached"}
${SEP}
Skills: ${result.skillCount}
Path: ${result.registryPath}
Status: ${result.regenerated ? "regenerated" : "cache hit (no changes)"}`
}

export const formatWorktreeOp = (op: string, worktree: WorktreeEntry): string => {
  return `Worktree ${op}: ${worktree.id}
${SEP}
Repo: ${worktree.repo}
Branch: ${worktree.branch}
Status: ${worktree.status}
Agent: ${worktree.agentId}`
}

export const formatError = (error: { _tag: string; message?: string; runId?: string; command?: string }): string => {
  return `ERROR: ${error._tag}
${SEP}
${error.message ?? error.command ?? error.runId ?? "Unknown error"}`
}
