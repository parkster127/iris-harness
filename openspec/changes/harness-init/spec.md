# Spec: iris-harness

## Requirements

1. `iris_harness_start` creates a run and persists JSON state.
2. `iris_harness_phase` updates phase status.
3. `iris_harness_memory` saves to Engram and run state.
4. `iris_harness_verify` runs commands and records results.
5. `iris_engram_health`, `iris_gentle_ai_health` report real connectivity.
6. `iris_sdd_status` and `iris_sdd_continue` call Gentle-AI CLI natively.
7. No tool returns hardcoded text.

## Scenarios

- Given Engram running, when I save memory, then it persists to SQLite.
- Given Gentle-AI installed, when I run sdd-status, then it returns real JSON.
- Given a failed verify command, then the tool returns an error.
