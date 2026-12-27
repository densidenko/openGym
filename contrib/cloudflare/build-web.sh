#!/bin/sh
# The app with its 180 px media and the headers web/nginx.conf.template sends, into dist/web.
set -e
cd "$(dirname "$0")"
out=$PWD/dist/web root=$PWD/../..
(cd "$root/frontend" && npx vite build --outDir "$out" --emptyOutDir)
mkdir -p "$out/exercise-media"
cp -R "$root/catalogue/media/." "$out/exercise-media/"
for d in still clip; do cp -R "$root/catalogue/media-own/$d/." "$out/exercise-media/$d/"; done
cp "$root/catalogue/media-own/NOTICE.md" "$out/exercise-media/NOTICE-own.md"
csp=$(sed -n 's/^ENV CONTENT_SECURITY_POLICY="\(.*\)"$/\1/p' "$root/web/Dockerfile")
[ -n "$csp" ] || { echo "no CONTENT_SECURITY_POLICY in web/Dockerfile" >&2; exit 1; }
cat > "$out/_headers" <<H
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  Content-Security-Policy: $csp
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/exercise-media/*
  Cache-Control: public, max-age=2592000, immutable
  Cross-Origin-Resource-Policy: same-origin
H
find "$out" -type f | wc -l
