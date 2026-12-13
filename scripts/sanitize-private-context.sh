#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cache="$(mktemp -d)"
trap 'rm -rf "$cache"' EXIT

# Encoded so this public checker does not embed the blocked context verbatim.
patterns=(
  QmVyZXNoaXQ= QmFtYXE= TU1CUQ== Z3VpbGhlcm1lLm1pcmFuZGE=
  d29ya3NwYWNlL2Rldi9sb2NhbA== LmxvY2FsL2JlcmVzaGl0
  Zm9ybWFsaXphdGlvbg== Y3JlZGl0LXNpbXVsYXRpb24=
  Y3JlZGl0LWZvcm1hbGl6YXRpb24= U2FsZXNmb3JjZQ== Q0FG
  Z3VpbGhlcm1lLm1pcmFuZGFAZ3J1cG9iYW1hcS5jb20uYnI=
  bGFuZ3VhZ2Utc2VtYW50aWNzLmFnZW50Lm1k
  L2hvbWUvZ3VpbGhlcm1l
)
private_id_patterns=('ADO-[0-9]+' 'US-[0-9]+' 'Task-[0-9]+' 'AB#[0-9]+')
# Maintainer-local report and plan paths belong in the Git-ignored .local/ tree only.
private_path_patterns=('\.local/[A-Za-z0-9_-]+/')

cd "$root"
npm --cache "$cache" pack --dry-run --json | node -e '
let text=""; process.stdin.on("data", c => text += c); process.stdin.on("end", () => {
  for (const pack of JSON.parse(text)) for (const file of pack.files) process.stdout.write(file.path + "\0");
});' > "$cache/files"

# Portable read loop instead of mapfile for macOS Bash 3.2.
files=()
while IFS= read -r -d '' file; do
  files+=("$file")
done < "$cache/files"
if [[ ! -s "$cache/files" ]]; then
  echo "FAIL empty package listing" >&2
  exit 1
fi

check_files() {
  local mode="$1" pattern="$2" description="$3"
  if grep "$mode" -l -- "$pattern" "${files[@]}" >&2; then
    echo "FAIL $description in publishable files" >&2
    exit 1
  elif [[ $? -ne 1 ]]; then
    echo "FAIL could not scan publishable files" >&2
    exit 1
  fi
}

for encoded in "${patterns[@]}"; do
  pattern="$(printf '%s' "$encoded" | base64 --decode)"
  check_files -F "$pattern" "private context"
done
for pattern in "${private_id_patterns[@]}"; do
  check_files -E "$pattern" "private tracker identifier"
done
for pattern in "${private_path_patterns[@]}"; do
  check_files -E "$pattern" "private maintainer path"
done

echo "PASS no blocked private context in publishable files"
