#!/usr/bin/env bash
# Prints the next version name, YYYY.M.D then YYYY.M.D.2 and on, from the date in Paris (or $1) and the v* tags.
set -euo pipefail

day=${1:-$(TZ=Europe/Paris date +%F)}
[[ $day =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2})$ ]] || { echo "not a YYYY-MM-DD date: $day" >&2; exit 2; }
base="${BASH_REMATCH[1]}.$((10#${BASH_REMATCH[2]})).$((10#${BASH_REMATCH[3]}))"

last=0
while read -r tag; do
    if [[ $tag == "v$base" ]]; then
        n=1
    else
        n=${tag#"v$base."}
    fi
    [[ $n =~ ^[0-9]+$ ]] && ((n > last)) && last=$n
done < <(git tag --list "v$base" "v$base.*")

if ((last == 0)); then echo "$base"; else echo "$base.$((last + 1))"; fi
