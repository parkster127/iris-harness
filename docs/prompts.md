# iris-harness prompt playbook

Prompt templates for orchestrating Spec-Driven Development with iris-harness,
`termctrl`, git worktrees, and persistent memory.

## Start a run

```text
Start an iris-harness run for SDD change "<change-name>" in the current project.
Load Engram context. Create the OpenSpec change. Refresh the skill registry.
Then run the first applicable phase.

1. iris_harness_start(title="<change-name>", load_context=true)
2. iris_sdd_new(run_id=..., change_name="<change-name>")
3. iris_skill_registry_refresh(run_id=...)
4. iris_run_phase(run_id=..., change="<change-name>", repo="<target-repo>")
```

## Poll a background agent

```text
Check the status of run <run-id>. Show the current phase and a snapshot of the
termctrl agent in worktree <worktree-id>. Tell me if it is blocked, finished, or
still working.

iris_harness_phase_status(run_id=..., worktree_id=...)
```

## Multi-repo parallel coding

```text
For SDD change "<change-name>", create isolated coding worktrees for repos api
and pwa. Spawn termctrl agents for each. Poll both every 30-60 seconds until
both complete or fail. Report any blocker found in snapshots.

1. iris_run_phase(run_id=..., change="<change-name>", repo="api")
2. iris_run_phase(run_id=..., change="<change-name>", repo="pwa")
3. iris_harness_phase_status(run_id=...)  # repeat for each worktree
```

## Commit and merge a worktree

```text
Stop the agent in worktree <worktree-id>, commit the changes, and merge the
branch back into the base branch.

1. iris_worktree_stop(run_id=..., worktree_id=...)
2. iris_worktree_commit(run_id=..., worktree_id=..., message="feat(scope): ...")
3. iris_worktree_merge(run_id=..., worktree_id=..., target_branch="develop")
```

## Clean up

```text
The run <run-id> is finished. Remove all worktrees created during the run and
close the AgentOS session with a summary of decisions and verification.

1. iris_worktree_remove(run_id=..., worktree_id=...) for each worktree
2. agentos_close_session(project="<project>", summary="...",
   verification="...", next="...")
```
