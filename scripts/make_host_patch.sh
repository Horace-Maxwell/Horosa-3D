#!/bin/bash
# 改过展开的主仓源码(build/horosa-src)里的文件之后,重做 app/host/horosa-hooks.patch:
#   bash scripts/make_host_patch.sh [新加进补丁的文件(相对主仓根)…]
# 已在补丁里的文件自动带上;底稿 = 展开时用的那一份(HOROSA_REF 钉住的提交,或 HOROSA_WORKTREE 指的快照)。重做完,展开的树照旧可用(horosa_src.sh 认得出补丁已打)。
set -euo pipefail
QUEST=$(cd "$(dirname "$0")/.." && pwd)
REPO=${HOROSA_REPO:-$(cd "$QUEST/.." && pwd)/Horosa-Public}
PATCH="$QUEST/app/host/horosa-hooks.patch"
SRC=${HOROSA_SRC_DIR:-$QUEST/build/horosa-src}
REF=$(tr -d '[:space:]' < "$QUEST/HOROSA_REF")
case "$(cat "$SRC/.horosa-ref")" in worktree:*) BASE=$(sed 's/^worktree:\(.*\) taken:.*$/\1/' "$SRC/.horosa-ref");; *) BASE=;; esac
TMP=$(mktemp -d)
# 快照里标着「不随发布走」的段落两边都先剔掉:补丁最终要打在公开源码上
public_copy(){ python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from release_filter import project; d = project(open(sys.argv[2], "rb").read(), sys.argv[2]); assert d is not None, "整个文件不随发布走"; open(sys.argv[3], "wb").write(d)' "$QUEST/engine" "$1" "$2"; }
trap 'find "$TMP" -depth -delete' EXIT
git init -q "$TMP"
FILES=$( { sed -n 's#^diff --git a/\(.*\) b/.*#\1#p' "$PATCH"; printf '%s\n' "$@"; } | sed '/^$/d' | sort -u)
while IFS= read -r f; do
  mkdir -p "$TMP/$(dirname "$f")"
  if [ -n "$BASE" ]; then
    [ ! -f "$BASE/$f" ] || { public_copy "$BASE/$f" "$TMP/$f"; git -C "$TMP" add -f -- "$f"; }
  elif git -C "$REPO" cat-file -e "$REF:$f" 2>/dev/null; then git -C "$REPO" show "$REF:$f" > "$TMP/$f"; git -C "$TMP" add -f -- "$f"; fi
done <<< "$FILES"
git -C "$TMP" -c user.name=x -c user.email=x@x commit -q --allow-empty -m base
while IFS= read -r f; do public_copy "$SRC/$f" "$TMP/$f"; git -C "$TMP" add -f -- "$f"; done <<< "$FILES"
NOTE=$(sed '/^diff --git/,$d' "$PATCH")
{ [ -z "$NOTE" ] || printf '%s\n' "$NOTE"; git -C "$TMP" diff --cached --no-color --abbrev=7; } > "$TMP/new.patch"
mv "$TMP/new.patch" "$PATCH"
# 展开的树已经带着这些改动:把缓存键换成新补丁的,免得下次整个重展开
KEY=$(cat "$SRC/.horosa-ref")
echo "${KEY% host:*} host:$(shasum -a 256 "$PATCH" | cut -c1-16)" > "$SRC/.horosa-ref"
echo "补丁重做好:$(grep -c '^diff --git' "$PATCH") 个文件"
