# Sheepdog

Status of the servers at home, at **sheepdog.adrianlam.com** behind Cloudflare Access, with phone alerts through Howl. View only: nothing here can change anything at home.

- **`reporter/`** runs at home in a container. Every minute it reads Portainer, Glances, Uptime Kuma and SABnzbd, and sends one summary out. It only makes outgoing connections, so no port is opened.
- **The Worker** (`src/`) keeps the latest report, 30 days of history and a year of activity in one Durable Object. Its alarm raises "Home is offline" when no report arrives for 5 minutes.
- **The page** (`public/`) is an empty shell. All data comes from `/api/v1/*`, which needs a valid Access sign-in for the allowed email.

**Kennel** shows a Home servers card from `SheepdogSummary` (`src/kennel-entry.js`), over a service binding. It can only read a short summary, and isn't reachable from the web.

## What leaves home

Names of hosts, stacks, containers and app checks, their state, and CPU, memory, disk and download figures. Never IP addresses, MAC addresses, web addresses, or keys: `reporter/src/clean.js` checks each report and holds it back if one gets through. UniFi isn't read at all. Uptime Kuma's checks are sent by name, so keep network devices off its `homepage` status page.

## Alerts

| Alert | When | Priority |
| --- | --- | --- |
| Home is offline | No report for 5 minutes | High |
| A host is offline | 10 minutes | High |
| A container is unhealthy, keeps restarting or has failed | 10 minutes | Normal |
| A disk is filling up | 90%, and again at 95% | Normal, then High |

Each one is followed by a "Fixed" message. A container you stop on purpose raises no alert. Apps that are down show on the page, but Uptime Kuma sends those alerts itself.

## Setting it up

1. **Deploy the Worker**: connect this repo in Workers Builds. Howl must be deployed first.
2. **Access**: add a self-hosted application for `sheepdog.adrianlam.com` that allows only your email. Add a second one for the path `sheepdog.adrianlam.com/api/home` with a **Bypass** policy for everyone. The reporter can't sign in, so the Worker checks its key instead.
3. **Reporter key**: make one, and keep it for step 6.

   ```
   openssl rand -hex 32
   ```

   Then get its SHA-256, which is all the Worker stores:

   ```
   printf %s 'THE_KEY' | sha256sum
   ```

4. **Worker secrets**: `ACCESS_TEAM`, `ACCESS_AUD`, `ALLOWED_EMAIL`, and `REPORTER_KEY_HASH` (the SHA-256).
5. **Portainer**: create a user with the read-only **Helpdesk** role on each environment and make an access token for it. Get the certificate's fingerprint from a computer at home:

   ```
   openssl s_client -connect PORTAINER_ADDRESS:9443 </dev/null 2>/dev/null | openssl x509 -noout -fingerprint -sha256
   ```

6. **Reporter**: deploy the stack from the lamaservers repo, with the settings listed at the top of `reporter/src/config.js` as stack environment variables.

If Portainer's certificate is ever replaced, the reporter stops reading Portainer until `PORTAINER_CERT_SHA256` is updated. This is deliberate: its key is never sent to a server it doesn't recognise.

## Working on it

`npm test` runs the Worker and reporter tests. `npm run check` runs the style check and a dry-run deploy. `public/shared/`, `src/lib/` and the checks in `.github/` come from the app kit (`mini-apps-shared`, `sync.sh`); change them there.
