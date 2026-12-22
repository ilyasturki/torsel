#!/usr/bin/env bash
# Prints the titles of the commits that changed the app since the last v* tag; nothing means nothing to release.
set -euo pipefail

app=(
    src static android capacitor.config.ts vite.config.ts tsconfig.json package.json bun.lock
    scripts/sql-worker-plugin.ts
    ':(exclude)src/lib/server'
    ':(exclude,glob)src/**/+server.ts'
    ':(exclude,glob)src/**/*.server.ts'
    ':(exclude,glob)src/**/*.test.ts'
)

range=HEAD
if previous=$(git describe --tags --match 'v*' --abbrev=0 2>/dev/null); then range="$previous..HEAD"; fi

git log --no-merges --format='- %s' "$range" -- "${app[@]}"
