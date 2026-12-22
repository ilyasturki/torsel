#!/usr/bin/env bash
# Usage: scripts/release-verify.sh <apk> <version name> <version code>
set -euo pipefail

apk=$1 name=$2 code=$3
tools="$ANDROID_HOME/build-tools/36.0.0"

"$tools/apksigner" verify --print-certs "$apk"
badging=$("$tools/aapt2" dump badging "$apk")
head -n 1 <<<"$badging"
case "$(head -n 1 <<<"$badging")" in
    *"name='io.github.ilyasturki.torsel' versionCode='$code' versionName='$name'"*) ;;
    *) echo "::error::The APK does not say io.github.ilyasturki.torsel $name ($code)." >&2; exit 1 ;;
esac
