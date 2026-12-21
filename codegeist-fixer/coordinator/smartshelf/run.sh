#!/usr/bin/env bash
# Executed only in a new Daytona sandbox. The workflow supplies the reviewed
# repair files separately from the source snapshot. No Docker socket is needed.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive CI=true DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
work=$(mktemp -d)
cd "$work"
apt-get update -qq
apt-get install -y -qq --no-install-recommends git python3 ca-certificates > install.log
# Extract only the client binaries. This creates a real standalone Compose
# installation outside the Docker plugin search path without starting dockerd.
apt-get download docker.io docker-compose-v2 > packages.log
for package in ./*.deb; do dpkg-deb -x "$package" tools; done
mkdir bin
cp "$(find tools -type f -name docker -perm /111 -print -quit)" bin/docker
cp "$(find tools -type f -name docker-compose -perm /111 -print -quit)" bin/docker-compose
export PATH="$work/bin:$PATH"
docker --version
docker-compose version
dotnet --version
# DEFENDERS_INPUT
python3 - "$archive" <<'PY'
import pathlib, sys, zipfile
base = pathlib.Path("source").resolve()
with zipfile.ZipFile(sys.argv[1]) as archive:
    entries = archive.infolist()
    if len(entries) > 5000 or sum(f.file_size for f in entries) > 32*1024*1024:
        raise SystemExit("Unexpected archive size")
    for entry in entries:
        path = (base / entry.filename).resolve()
        if not path.is_relative_to(base) or ".git" in path.parts:
            raise SystemExit("Unexpected archive entry")
    archive.extractall(base)
PY
shopt -s nullglob
roots=(source/*/SmartShelfAI.slnx)
test "${#roots[@]}" -eq 1
cd "$(dirname "${roots[0]}")"
git init -q
git add -A
git -c user.name=Defenders -c user.email=defenders@localhost commit -qm "SmartShelf baseline"
printf 'CHECKOUT_OK\n'
if docker compose config > "$work/baseline.log" 2>&1; then
    echo "Expected the missing-plugin failure but Compose was available"
    exit 41
fi
head -n 5 "$work/baseline.log"
grep -Eiq 'unknown command.*compose|compose.*not a docker command' "$work/baseline.log"
echo "DEFENDERS_COMPOSE_FAILURE_REPRODUCED=1"
mkdir -p scripts
test ! -e scripts/compose.ps1
cp "$work/compose.ps1" scripts/compose.ps1
python3 "$work/repair.py"
git add -N scripts/compose.ps1
git diff --check
pwsh -NoProfile -File ./scripts/compose.ps1 --profile simulator config --services > "$work/services"
cat "$work/services"
for svc in smartshelf.api smartshelf.dashboard smartshelf.simulator; do grep -Fxq "$svc" "$work/services"; done
if pwsh -NoProfile -File ./scripts/compose.ps1 -f missing-file.yml config > "$work/invalid.log" 2>&1; then
    echo "Launcher masked a Compose error"
    exit 46
fi
echo "DEFENDERS_COMPOSE_VALIDATED=3"
export DOTNET_PROCESSOR_COUNT=1
dotnet build SmartShelfAI.slnx --configuration Release -m:1 -p:UseSharedCompilation=false
dotnet test SmartShelfAI.slnx -c Release --no-build -m:1 --logger trx --results-directory "$work/tests"
python3 - "$work/tests" <<'PY'
import pathlib, sys, xml.etree.ElementTree as ET
reports = {}
for path in pathlib.Path(sys.argv[1]).glob("*.trx"):
    root = ET.parse(path)
    counts = root.find(".//{*}Counters")
    passed = int(counts.get("passed"))
    if passed < 1 or passed != int(counts.get("total")):
        raise SystemExit("Incomplete or failed tests")
    suite = pathlib.Path(root.find(".//{*}UnitTest").get("storage")).stem.lower()
    reports[suite] = passed
for suite in ("unit", "integration"):
    count = reports["smartshelf." + suite + "tests"]
    print(f"DEFENDERS_{suite.upper()}_PASSED={count}")
PY
test "$(git diff --name-only)" = "$(printf 'README.md\nSmartShelfAI.slnx\nscripts/compose.ps1')"
git diff --check
git diff --binary > "$work/review.patch"
printf 'DEFENDERS_PATCH_BYTES=%s\n' "$(wc -c < "$work/review.patch")"
sha256sum "$work/review.patch" | awk '{print "DEFENDERS_PATCH_SHA256=" $1}'
echo DEFENDERS_PATCH_STAT_BEGIN
git diff --stat
echo DEFENDERS_PATCH_STAT_END
for path in README.md SmartShelfAI.slnx scripts/compose.ps1; do
    echo DEFENDERS_FILE_BEGIN
    echo "DEFENDERS_FILE_PATH=$path"
    printf 'DEFENDERS_FILE_CONTENT_B64='
    base64 -w0 "$path"
    printf '\nDEFENDERS_FILE_END\n'
done
echo 'DEFENDERS_PATCH_READY=1'
