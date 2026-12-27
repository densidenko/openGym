# openGym on Cloudflare Workers

The app as static assets, `api/` in one Durable Object. `api/` itself is not changed: `build.mjs`
bundles it as a function, and `sqlite-fs.js` gives it the part of `node:fs` it uses, kept in the
object's SQLite database. It fits the Workers Free plan for a household.

```bash
npm install
npm test             # sqlite-fs.js against node:fs
npm run test:api     # api/'s own server tests, on workerd
sh build-web.sh      # the app, its media and headers, into dist/web

# first deploy: set RP_ID, ORIGIN and the route in wrangler.jsonc, then
echo "FIRST_INVITE=$(openssl rand -hex 8)" > .first-invite && cat .first-invite
npx wrangler deploy --secrets-file .first-invite
```

Create your profile with that code: it becomes the owner, and makes the other invites in the admin
dashboard. For local work put `RP_ID=localhost`, `ORIGIN=http://localhost:8787` and `INVITE_ONLY=0`
in `.dev.vars` and run `npx wrangler dev --local-upstream localhost:8787`.

What is different from the Docker setup:

- The AI Coach is off (`COACH_DISABLED`): its CLI adapters need child processes, and the rest has not been tried here.
- Sign-in through a provider (OIDC) works, but not with ID tokens signed with PS256, PS384 or PS512:
  the runtime cannot check those, so they are refused.
- The optional MCP container is not part of this.
- There is no shell, so no `node recover.js`. Keep a second way into the owner's profile (another
  passkey on another device), or a second admin.
- There is no `./data` to copy. Export your profile from Settings: that is the only backup.
- The free plan allows 1 GB per object and 100,000 rows written a day. The object stays loaded for
  an hour after the last request, so rest timers fire, and then wakes every five minutes for reminders.
