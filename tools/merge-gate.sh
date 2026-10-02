#!/usr/bin/env bash
# The merge gate: merge each track/* branch into main when its merge is conflict-free and green (tsc + bun test, incl.
# the golden master). The merge is built and tested in a scratch worktree; main only fast-forwards to a tested commit,
# and never while the main checkout has uncommitted changes or is not on main. Other prefixes (spike/, codex/ …) are
# never merged.
#
# Usage: tools/merge-gate.sh [--loop SECONDS]        (bun run gate; bun run gate --loop 300)
#   SCRIM_WT_DIR   where the scratch worktree (_gate), the log (merge-gate.log) and the last tsc / test output live.
#                  Default: <parent of the main checkout>/.echo-strike-wt if it exists, else <parent>/.scrim-wt.
#   SCRIM_GATE_TIMEOUT   a test's time limit in ms (default 20000). Raise it while many agents load the machine: a
#                  heavy test that needs 22 s under load is not a failing test.
# One gate runs per directory (a lock: _gate.lock). The script this came from (auto-merge.sh, outside the repository)
# keeps its own scratch worktree and log, so the two never share one.
set -uo pipefail

# The main checkout is the first entry of `git worktree list`, whichever worktree this script is run from.
SELF=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
MAIN=$(git -C "$SELF" worktree list --porcelain | sed -n '1s/^worktree //p')
[[ -n "$MAIN" && -d "$MAIN" ]] || { echo "merge-gate: no git checkout found from $SELF" >&2; exit 1; }
MAIN_GIT=$(git -C "$MAIN" rev-parse --absolute-git-dir)
[[ -d "$MAIN/node_modules" ]] || { echo "merge-gate: $MAIN has no node_modules (run bun install there: the scratch worktree links to it)" >&2; exit 1; }

PARENT=$(dirname "$MAIN")
if [[ -n "${SCRIM_WT_DIR:-}" ]]; then HERE=$SCRIM_WT_DIR
elif [[ -d "$PARENT/.echo-strike-wt" ]]; then HERE=$PARENT/.echo-strike-wt
else HERE=$PARENT/.scrim-wt; fi
mkdir -p "$HERE" || exit 1
HERE=$(cd "$HERE" && pwd)

TMP=$HERE/_gate
LOG=$HERE/merge-gate.log
LOCK=$HERE/_gate.lock
TRAILER="Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"

log() { echo "$(date '+%m-%d %H:%M:%S') $*" | tee -a "$LOG"; }

# One gate per directory: two would build and test in the same scratch worktree. A lock whose process is gone is taken over.
if ! mkdir "$LOCK" 2>/dev/null; then
  pid=$(cat "$LOCK/pid" 2>/dev/null)
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    echo "merge-gate: already running in $HERE (pid $pid; remove $LOCK if that is not a gate)" >&2
    exit 1
  fi
fi
echo $$ >"$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

main_busy() {
  [[ -n "$(git -C "$MAIN" status --porcelain --untracked-files=no)" ]] && return 0
  [[ -e "$MAIN_GIT/MERGE_HEAD" || -e "$MAIN_GIT/rebase-merge" || -e "$MAIN_GIT/rebase-apply" ]] && return 0
  [[ "$(git -C "$MAIN" branch --show-current)" != "main" ]] && return 0
  return 1
}

# The suite itself runs without the variable: its own test of this script expects the default.
GATE_TIMEOUT=${SCRIM_GATE_TIMEOUT:-20000}
run_tests() { (cd "$TMP" && env -u SCRIM_GATE_TIMEOUT bun test --parallel=8 --timeout "$GATE_TIMEOUT" >"$HERE/.test.txt" 2>&1); }

merge_one() {
  local branch=$1
  local n; n=$(git -C "$MAIN" rev-list --count "main..$branch")
  [[ "$n" == "0" ]] && return 0
  if main_busy; then log "wait $branch: main checkout has uncommitted changes"; return 0; fi
  git -C "$MAIN" worktree remove --force "$TMP" 2>/dev/null
  git -C "$MAIN" worktree add -q --detach "$TMP" main || { log "skip $branch: cannot create scratch worktree"; return 0; }
  ln -s "$MAIN/node_modules" "$TMP/node_modules"
  if ! git -C "$TMP" merge -q --no-ff "$branch" -m "chore: merge $branch into main ($n commits)" -m "$TRAILER" >/dev/null 2>&1; then
    git -C "$TMP" merge --abort 2>/dev/null
    log "HOLD $branch: conflicts with main — the branch must merge main"
    git -C "$MAIN" worktree remove --force "$TMP"; return 0
  fi
  if ! (cd "$TMP" && bunx tsc --noEmit >"$HERE/.tsc.txt" 2>&1); then
    log "HOLD $branch: tsc fails after merge ($(head -1 "$HERE/.tsc.txt"))"
    git -C "$MAIN" worktree remove --force "$TMP"; return 0
  fi
  # A loaded machine (many agents) can push a heavy test past bun's 5 s default: allow 20 s, and retry once.
  if ! run_tests && ! run_tests; then
    log "HOLD $branch: tests fail after merge ($(grep -m1 -E '\(fail\)' "$HERE/.test.txt"))"
    git -C "$MAIN" worktree remove --force "$TMP"; return 0
  fi
  local tested; tested=$(git -C "$TMP" rev-parse HEAD)
  git -C "$MAIN" worktree remove --force "$TMP"
  if main_busy; then log "wait $branch: main became busy"; return 0; fi
  if git -C "$MAIN" merge -q --ff-only "$tested"; then
    log "MERGED $branch ($n commits) -> main $(git -C "$MAIN" rev-parse --short HEAD)"
  else
    log "skip $branch: main moved; retry next round"
  fi
}

round() {
  for b in $(git -C "$MAIN" branch --format='%(refname:short)' | grep '^track/'); do merge_one "$b"; done
}

if [[ "${1:-}" == "--loop" ]]; then
  every=${2:-600}
  while true; do round; sleep "$every"; done
else
  round
fi
