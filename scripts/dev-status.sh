#!/usr/bin/env bash
# Prints the project status for the dev- skills. Read-only.
# Build order: docs/project-context.md A8. State: OpenSpec + git.
#   done        = change archived on main (openspec/changes/archive/<date>-<name>)
#   in progress = a local branch with the item's name
set -u
cd "$(dirname "$0")/.."

section() { printf '\n== %s ==\n' "$1"; }

done_names=" $(git ls-tree -d --name-only main:openspec/changes/archive/ 2>/dev/null \
  | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//' | tr '\n' ' ') "

prs=""
if git remote get-url origin >/dev/null 2>&1 && command -v gh >/dev/null 2>&1; then
  prs=" $(gh pr list --state open --json number,headRefName \
    --template '{{range .}}{{.headRefName}}#{{.number}} {{end}}' 2>/dev/null) "
fi

section "Build order (docs/project-context.md A8)"
next=""
while IFS= read -r line; do
  name=$(sed -E 's/^[0-9]+\. `([a-z0-9-]+)`.*/\1/' <<<"$line")
  needs=$(sed -E 's/.*\(needs: ([^)]*)\).*/\1/' <<<"$line" | tr ',' ' ')
  blocked=""
  if [[ "$done_names" == *" $name "* ]]; then
    state="done"
  elif git show-ref --verify --quiet "refs/heads/$name"; then
    tasks=$(git show "$name:openspec/changes/$name/tasks.md" 2>/dev/null || true)
    if [ -z "$tasks" ]; then
      state="in progress (no tasks yet)"
    else
      total=$(grep -cE '^- \[( |x)\]' <<<"$tasks")
      ticked=$(grep -cE '^- \[x\]' <<<"$tasks")
      state="in progress ($ticked/$total tasks)"
      [ "$ticked" -eq 0 ] && state="$state, proposal waiting for go?"
      blocked=$(grep -m1 '^BLOCKED:' <<<"$tasks" || true)
    fi
    pr=$(grep -oE " $name#[0-9]+ " <<<"$prs" | tr -d ' ' || true)
    [ -n "$pr" ] && state="$state, PR ${pr#*#}"
  else
    state="todo"
    if [ -z "$next" ]; then
      ready=1
      for n in $needs; do
        [ "$n" = "—" ] && continue
        [[ "$done_names" == *" $n "* ]] || ready=0
      done
      [ "$ready" -eq 1 ] && next="$name"
    fi
  fi
  printf '%-16s %s\n' "$name" "$state"
  [ -n "$blocked" ] && echo "  $blocked"
done < <(grep -E '^[0-9]+\. `[a-z0-9-]+` \(needs:' docs/project-context.md)
echo "next: ${next:-none ready}"

section "Git"
echo "branch: $(git branch --show-current 2>/dev/null || echo unknown)"
echo "uncommitted files: $(git status --porcelain -uall 2>/dev/null | wc -l | tr -d ' ')"
fixes=$(git branch --format='%(refname:short)' --list 'fix-*' | tr '\n' ' ')
echo "fix branches: ${fixes:-none}"
git remote get-url origin >/dev/null 2>&1 || echo "no remote 'origin': shipping is not possible yet"
