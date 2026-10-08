#!/usr/bin/env bash
# Land one track branch the way tools/merge-gate.sh does, without touching the other track/* branches (the lead's tool:
# the lead looks at a branch's screenshots first, then lands it alone). Worktrees live in SCRIM_WT_DIR (default: the
# main checkout's sibling .echo-strike-wt).
# Usage: land.sh <branch>            — merges into a scratch copy of main, type-checks, runs the suite, prints the head.
#        land.sh <branch> go <head>  — fast-forwards main to a head tested before.
set -u
SELF=$(cd "$(dirname "$0")" && pwd)
MAIN=$(git -C "$SELF" worktree list --porcelain | sed -n '1s/^worktree //p')
WT=${SCRIM_WT_DIR:-$(dirname "$MAIN")/.echo-strike-wt}
B=$1
NAME=${B#track/}
T=$WT/_land-$NAME
busy() { [[ -n "$(git -C $MAIN status --porcelain --untracked-files=no)" || "$(git -C $MAIN branch --show-current)" != main ]]; }

if [[ "${2:-}" == "go" ]]; then
  busy && { echo "main checkout busy"; exit 1; }
  git -C $MAIN merge -q --ff-only "$3" || { echo "main moved: re-test"; exit 1; }
  echo "$(date '+%m-%d %H:%M:%S') MERGED $B -> main $(git -C $MAIN rev-parse --short HEAD) [by the lead]" >> $WT/merge-gate.log
  git -C $MAIN worktree remove --force $T 2>/dev/null
  git -C $MAIN log --oneline -1
  exit 0
fi

busy && { echo "main checkout busy"; exit 1; }
N=$(git -C $MAIN rev-list --count main..$B)
git -C $MAIN worktree remove --force $T 2>/dev/null
git -C $MAIN worktree add -q --detach $T main && ln -s $MAIN/node_modules $T/node_modules
if ! git -C $T merge -q --no-ff $B -m "chore: merge $B into main ($N commits)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" >/dev/null 2>&1; then
  git -C $T merge --abort; echo "CONFLICT: $B must merge main"; exit 1
fi
cd $T
bunx tsc --noEmit > $T/.tsc.txt 2>&1 || { echo "TSC FAIL"; head -20 $T/.tsc.txt; exit 1; }
echo "tsc ok"
bun test --parallel=8 --timeout 60000 > $T/.test.txt 2>&1
tail -4 $T/.test.txt
for f in $(awk '/^tests\/.*\.test\.ts:$/{f=$1} /\(fail\)/{print f}' $T/.test.txt | tr -d ':' | sort -u); do
  echo "--- rerun alone: $f"; grep "(fail)" $T/.test.txt | head -3
  bun test "$f" 2>&1 | tail -3
done
echo "HEAD $(git -C $T rev-parse HEAD)"
