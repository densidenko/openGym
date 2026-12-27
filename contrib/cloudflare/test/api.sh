#!/bin/sh
# api/'s server tests, run against the Worker in workerd. What is left out cannot be put to it:
#   server-presence, wrapped-push  replace the process's clock
#   exits 0 on SIGTERM         nothing sends a Durable Object a signal
#   recover.js, admin socket   there is no shell to run `node recover.js` in (README.md)
#   unwritable / pinned files  the tests break DATA_DIR on disk; the copy in the object stays fine
#   folder modes               not copied back (sqlite-fs.test.js has them)
#   normalizes into a route    the runtime normalizes the URL, and there is no proxy rule to step around
#   trickled body              the socket is Cloudflare's to close, not api/'s
#   sign-ins still running     scrypt blocks here, so nothing is "still running" when the test looks
cd "$(dirname "$0")/.." || exit 1
node build.mjs --test || exit 1
here=$PWD
cd ../../api || exit 1
files=$(grep -l "'server.js'" test/*.test.js | grep -vE 'server-(presence|wrapped-push)')
NODE_OPTIONS="--import $here/test/on-workerd.mjs" exec node --test --test-concurrency="${JOBS:-5}" --test-timeout=30000 \
  --test-skip-pattern='exits 0 on SIGTERM|recover\.js asks|the admin socket is private|cannot write to is 503|media bookkeeping fails|unwritable \./data|holds at most 64 users|longer than the TTL is dropped|reading through the stat cache|folders are 0700|normalizes into a route|trickled body is cut|sign-ins (with the old password )?still running' \
  $files
