#!/bin/sh
# Build the self-hosting release archive: dist/nutmeg-<version>.tar.gz
#
#   ./scripts/package-release.sh            # version from package.json
#   ./scripts/package-release.sh 1.2.3
#
# Only files listed below are shipped, so local secrets (.env*), tooling files
# and build output can never end up in a release.
set -eu

cd "$(dirname "$0")/.."

VERSION="${1:-$(node -p "require('./package.json').version")}"
NAME="nutmeg-$VERSION"
OUT="dist"
STAGE="$OUT/$NAME"

rm -rf "$OUT"
mkdir -p "$STAGE"

for path in \
  src public drizzle scripts \
  Dockerfile docker-compose.yml docker-compose.build.yml docker-compose.proxy.yml Caddyfile .dockerignore \
  .env.example package.json pnpm-lock.yaml pnpm-workspace.yaml \
  next.config.ts tsconfig.json postcss.config.mjs eslint.config.mjs \
  drizzle.config.ts components.json \
  LICENSE README.md CHANGELOG.md SECURITY.md
do
  cp -R "$path" "$STAGE/"
done

# Tests and their fixtures are not needed to run Nutmeg.
rm -rf "$STAGE/src/test" "$STAGE/src/server/__tests__"
rm -f "$STAGE/scripts/package-release.sh"

# Pin the images this archive pulls to its own version.
sed -i.bak "s|NUTMEG_VERSION:-latest|NUTMEG_VERSION:-$VERSION|" "$STAGE/docker-compose.yml"
rm -f "$STAGE/docker-compose.yml.bak"

tar -czf "$OUT/$NAME.tar.gz" -C "$OUT" "$NAME"
( cd "$OUT" && shasum -a 256 "$NAME.tar.gz" > "$NAME.tar.gz.sha256" )
rm -rf "$STAGE"

echo "Built $OUT/$NAME.tar.gz"
cat "$OUT/$NAME.tar.gz.sha256"
