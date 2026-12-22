#!/bin/bash
# 改过展开的主仓源码(build/horosa-src)里的文件之后,重做 app/host/horosa-hooks.patch:
#   bash scripts/make_host_patch.sh [新加进补丁的文件(相对主仓根)…]
# 已在补丁里的文件自动带上;底稿 = HOROSA_REF 钉住的提交。重做完,展开的树照旧可用(horosa_src.sh 认得出补丁已打)。
set -euo pipefail
QUEST=$(cd "$(dirname "$0")/.." && pwd)
REPO=${HOROSA_REPO:-$(cd "$QUEST/.." && pwd)/Horosa-Public}
PATCH="$QUEST/app/host/horosa-hooks.patch"
SRC="$QUEST/build/horosa-src"
REF=$(tr -d '[:space:]' < "$QUEST/HOROSA_REF")
TMP=$(mktemp -d)
trap 'find "$TMP" -depth -delete' EXIT
git init -q "$TMP"
FILES=$( { sed -n 's#^diff --git a/\(.*\) b/.*#\1#p' "$PATCH"; printf '%s\n' "$@"; } | sed '/^$/d' | sort -u)
while IFS= read -r f; do
  mkdir -p "$TMP/$(dirname "$f")"
  if git -C "$REPO" cat-file -e "$REF:$f" 2>/dev/null; then git -C "$REPO" show "$REF:$f" > "$TMP/$f"; git -C "$TMP" add -f -- "$f"; fi
done <<< "$FILES"
git -C "$TMP" -c user.name=x -c user.email=x@x commit -q --allow-empty -m base
while IFS= read -r f; do cp "$SRC/$f" "$TMP/$f"; git -C "$TMP" add -f -- "$f"; done <<< "$FILES"
NOTE=$(sed '/^diff --git/,$d' "$PATCH")
{ [ -z "$NOTE" ] || printf '%s\n' "$NOTE"; git -C "$TMP" diff --cached --no-color --abbrev=7; } > "$TMP/new.patch"
mv "$TMP/new.patch" "$PATCH"
# 展开的树已经带着这些改动:把缓存键换成新补丁的,免得下次整个重展开
KEY=$(cat "$SRC/.horosa-ref")
echo "${KEY% host:*} host:$(shasum -a 256 "$PATCH" | cut -c1-16)" > "$SRC/.horosa-ref"
echo "补丁重做好:$(grep -c '^diff --git' "$PATCH") 个文件"
