#!/bin/bash

# Fails if a dependency is not pinned as the AICE style guides require:
#   - an npm dependency in package.json or package-lock.json has a range
#   - a Dockerfile FROM image has no exact tag, uses latest, or comes from an ARG
#   - a Compose image: has no exact tag or no @sha256: digest
set -euo pipefail

status=0

fail() {
  echo "ERROR: $1" >&2
  status=1
}

check_npm() {
  local filename="$1"
  local query="$2"
  local unpinned

  unpinned=$(jq -r "$query | to_entries[] | select(.value | test(\"^[^0-9]\")) | \"\(.key): \(.value)\"" "$filename")

  if [[ -n "$unpinned" ]]; then
    fail "Unpinned dependencies found in $filename:"
    echo "$unpinned" >&2
  fi
}

check_npm package.json '(.dependencies // {}, .devDependencies // {})'
check_npm package-lock.json '(.packages."".dependencies // {}, .packages."".devDependencies // {})'

# Dockerfile base images: an exact tag, written on the FROM line. A digest is
# not required for the Defra-owned defradigital/* images.
while IFS= read -r file; do
  stages=""
  while IFS= read -r line; do
    image=$(awk '{ for (i = 2; i <= NF; i++) if ($i !~ /^--/) { print $i; exit } }' <<<"$line")
    stage=$(awk 'tolower($(NF-1)) == "as" { print $NF }' <<<"$line")
    if [[ "$image" == *'${'* ]]; then
      fail "$file: image built from an ARG: $line"
    elif [[ "$image" != "scratch" && " $stages " != *" $image "* ]]; then
      name=${image%%@*}
      if [[ "${name##*/}" != *:* || "$name" == *:latest ]]; then
        fail "$file: image has no exact tag: $line"
      fi
    fi
    stages="$stages $stage"
  done < <(grep -iE '^FROM[[:space:]]' "$file" || true)
done < <(git ls-files '*Dockerfile' '*Dockerfile.*')

# Compose images: an exact tag and its digest.
while IFS= read -r file; do
  while IFS= read -r line; do
    image=$(awk '{ print $2 }' <<<"$line")
    name=${image%%@*}
    if [[ "${name##*/}" != *:* || "$name" == *:latest ]]; then
      fail "$file: Compose image has no exact tag: $line"
    elif [[ "$image" != *'@sha256:'* ]]; then
      fail "$file: Compose image has no @sha256 digest: $line"
    fi
  done < <(grep -E '^[[:space:]]*image:' "$file" || true)
done < <(git ls-files 'compose*.y*ml')

if [[ "$status" -eq 0 ]]; then
  echo "All dependencies are properly pinned."
fi

exit "$status"
