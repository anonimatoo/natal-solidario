#!/bin/sh
# Preserve existing refspecs, local commits and working tree changes.
set -eu
branch=fix/checkout-definitivo-20261219-034648
ref="refs/heads/$branch:refs/remotes/origin/$branch"
case "$(git remote get-url origin)" in
  https://github.com/anonimatoo/natal-solidario|https://github.com/anonimatoo/natal-solidario.git|git@github.com:anonimatoo/natal-solidario.git) ;;
  *) echo "Confirme a origem do repositório." >&2; exit 1 ;;
esac
if ! git config --get-all remote.origin.fetch | grep -Fxq -e "$ref" -e "+$ref" -e '+refs/heads/*:refs/remotes/origin/*' -e 'refs/heads/*:refs/remotes/origin/*'; then
  git config --add remote.origin.fetch "$ref"
fi
git fetch origin "$ref"
if [ -n "$(git status --porcelain)" ]; then
  echo "Referência atualizada. Alterações locais preservadas. Troca de branch interrompida." >&2
  exit 1
fi
if git show-ref --verify --quiet "refs/heads/$branch"; then
  git switch "$branch"
else
  git switch --track -c "$branch" "origin/$branch"
fi
test "$(git branch --show-current)" = "$branch"
git branch --set-upstream-to="origin/$branch" "$branch"
git merge --ff-only "origin/$branch"
git status -sb
