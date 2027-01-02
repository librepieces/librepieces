# LibrePieces layer: ports, facade and plugins

This fork removes all code under the Enterprise license (`packages/ee`,
`packages/server/api/src/app/ee`). The upstream MIT core still calls that code in
about 170 places. This folder replaces what was removed with three parts:

```
upstream core ──► facade/ (unstable) ──► ports/ (stable) ──► plugins
                  same names the          our own interfaces,  implement the
                  upstream imports        CE defaults          ports
```

| Folder | What it is | What changes when upstream changes |
|---|---|---|
| `ports/` | One interface per domain, plus a default implementation that behaves like the Community Edition | Rarely. Versioned in `PORTS_VERSION` |
| `facade/` | Exports the same symbols the core imported from `ee/`. No logic of its own: it translates and forwards to a port | Whenever `tsc` reports a new symbol or a different signature |
| `sdk/` | The server half of `@librepieces/plugin-sdk`: the only types a plugin sees | Rarely. Versioned in `SDK_VERSION` |
| `plugin-host/` | Loads installed plugins and gives each one its context (SQL, secrets, routes, mailer, events) | When a port it adapts changes |

## Rules

1. **The core is never edited by hand.** A script rewrites the `/ee/` imports to
   `/librepieces/facade/`. Every adaptation happens in the facade.
2. **Ports only use types from `@activepieces/shared`, `@activepieces/core-utils` and `fastify`.**
   No TypeORM entities or internal services in the interface: a plugin must not
   depend on upstream details.
3. **Every port has a CE default.** Without plugins the server behaves like the
   Community Edition. A feature with no CE equivalent throws `FeatureNotAvailableError`.
4. **The facade is written from the call sites in the MIT code**, never from the
   removed EE code.
5. **An incompatible change to a port is a MAJOR bump of `PORTS_VERSION`.**

## Ports

| Port | Responsibility | CE default |
|---|---|---|
| `access` | Roles, members, permission checks | Platform admins are Admin and operators Editor everywhere; owners are Admin of their personal project; team projects go through `project_member` |
| `plan` | Feature flags and limits | `OPEN_SOURCE_PLAN`, no limits |
| `credentials` | Secret-vault references in connections | Value unchanged |
| `mailer` | Transactional email (`send` with a typed message) | Not configured |
| `identity` | API keys, third-party sign-in | None |
| `lifecycle` | Events (several listeners) | Nobody listens |
| `audit` | Reading the audit history | Empty |
| `pieces` | Piece visibility | Everything visible |
| `projects` | Project limit, cleanup when a user is removed | No limit, does nothing |
| `embed`, `platformTemplates`, `concurrency` | Small features | Off |

No port, on purpose: **agents** (upstream changes them too often; without a plugin the facade throws
`FeatureNotAvailableError`, and the `agents` plugin uses an extension point of the plugin host instead) and **schema** (entities and the 20 old migrations are
MIT core, rewritten once, not a plugin).

## Map: what the core imported → port

| Removed import (`ee/...`) | Used in | Port |
|---|---|---|
| `rbacService.assertPrinicpalAccessToProject` | authorize, piece-metadata, invitations | `access.assertPrincipalAccess` |
| `assertUserHasPermissionToFlow` | flow.controller | `access.assertFlowOperation` |
| `editionRequiresRbac` | mcp-access, mcp-permissions | `access.isEnforced` |
| `projectMemberService.getRole` / `getPrincipalRoleOrThrow` | websockets, mcp | `access.getRole` |
| `projectMemberService.listProjectIdsWithPermission` / `hasPermissionOnAnyProject` | mcp, authorize | `access.*` |
| `projectMemberService.list` / `upsert`, `projectMemberRepo().find` | app-connection, invitations, user-service | `access.listMembers` / `addMember` / `listMemberUserIds` |
| `projectRoleService.*`, `projectRoleRepo()` | invitations | `access.getRoleByName` / `getRoleById` / `listRolesByIds` |
| `platformPlanService.getOrCreateForPlatform` / `onPlatformCreated` / `update` / `getUsage` | platform, ai-usage, mcp-usage | `plan.*` |
| `platformPlanService.check*ExceededLimit`, `projectLimitsService` | flow.controller, user-service, invitations | `plan.assertWithinLimit` |
| `secretManagersService.resolve*`, `containsSecretManagerReference` | app-connection (4) | `credentials.*` |
| `emailService.send*`, `smtpEmailSender.isSmtpConfigured` | otp, invitations, platform | `mailer.send` / `isConfigured` |
| `apiKeyService.getByValue` | authenticate | `identity.resolveApiKey` |
| `federatedAuthnService.getThirdPartyRedirectUrl` | flag.service | `identity.getThirdPartyRedirectUrl` |
| `gitRepoService.onDeleted` | flow, table controllers | `lifecycle.emit('project-resource.deleted')` |
| `alertsService.sendAlertOnRunFinish` | flow-run-hooks | `lifecycle.emit('flow-run.failed')` |
| `beginPlatformTeardown` | platform.controller | `lifecycle.emit('platform.deletion-requested')` |
| `AuditEventEntity` (query) | piece-upgrade | `audit.listFlowPieceUpgrades` |
| `resolveVisibility`, `VisibilityPolicy` | piece-metadata | `pieces.resolveVisibility` |
| `platformProjectService.deletePersonalProjectForUser` | user-service | `projects.onUserRemoved` |
| `assertMaximumNumberOfProjectsReachedByEdition` | mcp admin | `projects.assertCanCreateProject` |
| `embedSubdomainService.*` | embed-security, resume page | `embed.*` |
| `platformTemplateService.*` | template.service | `platformTemplates.*` |
| `concurrencyPoolService.*` | rate limiter | `concurrency.*` |
| About 45 Fastify modules and hooks registered in the CLOUD/ENTERPRISE cases of `app.ts` | app.ts | the facade exports empty modules; the module the active case registers mounts `librePieces.routes()` |
| `*.entity` entities | database-connection | generated by `tools/librepieces/generate-entities.mjs` from the schema of the MIT migrations (`librepieces-tools/schema-tool.ts verify` checks it) |
| 20 migrations in `ee/database` | postgres-connection | removed from the list (`strip-ee.mjs`); the COMMUNITY edition creates every table from MIT migrations only |
| `ee-authorization` (guards) | analytics, platform, template, invitations | MIT core in the facade (generic, no port) |
| `agent/*`, `openRouterApi`, `chatVisibilityHelper` | rpc, mcp oauth, file, ai-provider | off in the facade |

## Plugins

A plugin is a package built against `@librepieces/plugin-sdk` and nothing else. It ships `server.cjs` (CommonJS, its dependencies bundled) and, only when it adds pages, `web.js` (ESM, with `react`, `react-dom` and `react/jsx-runtime` left external). Its `package.json` declares them:

```json
"librepieces": { "id": "smtp", "sdk": "^0.2.0", "server": "dist/server.cjs", "web": "dist/web.js" }
```

- **Install:** `node packages/librepieces/plugins/install.mjs` reads `plugins.json` (committed: id, version, release url, sha256) and `plugins.local.json` (ignored: id → local plugin folder, for development; `--watch` copies again on every build). It writes `packages/librepieces/plugins/installed/<id>/{package.json, server.cjs, web.js}` plus the files the manifest lists in `librepieces.assets` (since SDK 0.7, copied by file name next to `server.cjs`, for example a piece tarball the plugin installs with `installArchive`), checks each sha256, and skips a plugin already installed at the pinned version. Run it before building the web app: the web bundles are part of the web build. The `Dockerfile` runs it after `COPY . .`, so the image carries every plugin `plugins.json` pins (all 21 today; opt-in plugins from other repositories, such as `librepieces-mcp-connections`, are added the same way); remove an entry to leave a feature off.
- **Server:** `librePieces.withPlugins` (wrapped around the database init in `main.ts`) loads every installed plugin, checks its SDK range, calls `register`, runs the plugin's SQL migrations after the core ones under the same lock (table `librepieces_plugin_migration`), then its `onReady` handlers. `LP_PLUGINS_DIR` overrides the folder.
- **What a plugin gets (SDK 0.7, `sdk/server.ts`, implemented in `plugin-host/`):**
  - SQL on the same database (`query`, `transaction`, `migrations`; no TypeORM), `secrets`, a Redis `cache`, `outbound` HTTP through `safeHttp`, `ids`, `identity` (API key hashing).
  - `http.route`: under `/api/v1/plugins/<id>`, or on the core path with `mount: 'api'`. Access is `public`, `platform-admin`, `platform-user`, `engine` or `{ project: { permission, from } }`, mapped to the core `securityAccess`; `principals` limits user, API key or engine. A thrown `pluginError` becomes the core error body.
  - `http.websocket` (SDK 0.4, `plugin-host/sockets.ts`): a WebSocket under `/api/v1/plugins/<id>`, opened from the page with `api.websocket` (`web/src/librepieces/plugin-host/plugin-socket.ts`). The host attaches to the HTTP server's `upgrade` event next to Socket.IO, waits for an `{ type: 'auth', token }` first message (so the token stays out of the URL), runs the core `authorizeOrThrow` with the route's access (`platform-admin`, `platform-user` or a project from a param or query; never public), answers `{ type: 'ready' }` and hands the plugin a small socket (`send`, `onMessage`, `onClose`, `pause`, `resume`, `bufferedAmount`, `isOpen`), not the `ws` object. It pings every 30 s and caps a message at 1 MiB unless the route raises it (16 MiB max). Close codes: 4401 unauthenticated, 4403 forbidden, 1011 handler error. `ws` is added to the api `package.json` by `strip-ee.mjs`. Plugin author guide: `docs/websockets.md` in the plugins repository.
  - `jobs.every` (one server per tick, through a Redis lock), `events.on` (`flow-run.failed`, `platform.deletion-requested`, `application-event`, `project-resource.deleted`, `project.created`), `events.emitApplicationEvent` (an audit event, checked against the shared `ApplicationEvent` schema and sent through the same `applicationEvents` path the core uses, so audit log and event streaming both get it), `mailer` (branded messages).
  - `plan.grant` (plan flags), `plan.setLimits` and `plan.checkLimit`, `flags.override`.
  - `usage.onCredits` (one owner): every credit the core charges through `billingProvider.trackFeature` (production runs, AI, chat, MCP) is handed to the plugin; the CE no-op provider still runs first and nothing is ever blocked. `usage.platformPlan` returns the plan as `GET /v1/platforms/:id` shows it.
  - Extension points, each with one owner: `access` (project roles), `auth` (federated sign-in, domains, SAML), `directory` (users, projects, members, sessions), `credentials` (secret references: one plugin `provide`s the resolver, and since SDK 0.6 any plugin can `resolve` references in its own values through the same port the connections use), `pieces` (visibility, required actions), `templates`, `files`, `projects` (export, apply, publish approval, `tryExclusive` fail-fast project lock over Redis, `pieces` availability, npm install and, since SDK 0.7, `installArchive` of a piece the plugin ships in its own package, all over `pieceInstallService`), `agents`.
  - `agents` also runs chat code through the core code-step sandbox (`runCode` → `executeCodeActionRun`, an `EXECUTE_ACTION` job on a worker, never in the API process), revalidates connections, and fills the run's `aiTools` from the AI capabilities (`aiToolConfigService.getEnabledTools`).
  - `localAuthn` (`plugin-host/authn.ts`): redeem a core OTP (password reset, email verification), check the captcha and the core password rule, set a password with the core hasher (new `tokenVersion`, every OTP of the identity dropped) and mark an identity verified.
  - `connections` (`plugin-host/connections.ts`): list, upsert, update and delete platform-scope (global) app connections through the core connection service; `pluginConnections.applyProjectSelection` adds a project to, or removes it from, global connections when a platform admin creates or edits it, only while `globalConnectionsEnabled` is granted.
  - `oauth2` (`plugin-host/oauth2.ts`, SDK 0.3, one owner): `providePlatformApps` sets the core `setPlatformOAuthService`, so `PLATFORM_OAUTH2` connections claim and refresh through the plugin. The plugin only makes the token request (with the app's secret, through `outbound`); the host builds the connection value, raises `INVALID_CLAIM` on a failed claim and an `invalid_grant` refresh error that marks the connection as failed. Without the plugin the core keeps its unimplemented service.
- **Web:** `packages/web/src/librepieces` finds the bundles with `import.meta.glob`, mounts each page at `/plugins/<id><path>` and adds menu items to the sidebar. A page and its menu item with `placement: 'platform-admin'` (SDK 0.5) live in Platform Admin instead: the page at `/platform/plugins/<id><path>` inside the admin shell (the old path redirects there), the item in the admin group it names (`group`: `platform`, `integrations`, `resources`, `security`, `developers`, `operations` or `account`; default `platform`; a group the menu no longer has becomes a "Plugins" group). `strip-ee.mjs` adds the one call in the admin sidebar (`pluginPlatformNav.withPluginItems`). A page gets a small UI kit from the host, an API client bound to its routes (including `websocket`), and `t` over the plugin's own translations.
- **Agent MCP tool sources (SDK 0.6):** a web plugin can list `agentMcpTools`. The agent's "Add MCP Server" dialog then opens on a choice between those sources and the manual form; a source renders its own editor (`plugin-host/agent-mcp-tool.tsx`) and hands back an ordinary MCP tool (URL, streamable HTTP, a bearer token). Editing a tool the source `owns` reopens that editor. `strip-ee.mjs` keeps the upstream dialog as the manual choice (three anchors in `mcp-tool-dialog/index.tsx`).
- **Plugin MCP servers on the internal API (worker):** an agent MCP tool whose URL path is `/api/v1/plugins/<id>/mcp/<key>` on any host is called on the worker's own API address (`getApiUrl()`: `127.0.0.1` when the worker runs with the app, else its `AP_FRONTEND_URL`), so it never goes through the ingress and needs no SSRF allow-list entry. Every other URL keeps the SSRF-filtered transport. `packages/server/worker/src/lib/librepieces/plugin-mcp.ts`, one import and one line in `agent-mcp-client.ts`.
- **Upstream edits** (in `strip-ee.mjs`): `main.ts` (import and wrap), `guards/index.tsx` and `app-nav.tsx` (import and one line each), `styles.css` (`@source` for the bundles) and `vite.config.mts` (`react`, `react-dom` in `dedupe`).
- **Ports:** `PORTS_VERSION` is 0.2.0; SDK 0.2 changed the pieces port to return rules.
- **SDK compatibility:** the host accepts a plugin whose `sdk` range starts anywhere from `OLDEST_COMPATIBLE_SDK` (0.2.0, `plugin-host/sdk-range.ts`) up to `SDK_VERSION`, because 0.3 to 0.7 only added to 0.2. Raise it on an incompatible change.
- **SDK release:** pushing a tag `sdk-v<version>` runs `librepieces-sdk.yml`, which builds `packages/librepieces/plugin-sdk` and attaches the `.tgz` and its sha256 to a GitHub release. An incompatible change to `sdk/` is a MAJOR bump.

## Edition

The fork runs as `AP_EDITION=ce`. In that edition `app.ts` registers only
`platformProjectModule` (projects, `GET /v1/platforms`, the worker project and the
plugin routes), `userModule` and the job handlers; this is the part of the facade
with real logic. What the CLOUD/ENTERPRISE cases register only has to compile.

The fork stays on CE in every setup; EE is not an option, because PGlite refuses any edition but CE.
So nothing in the CE case of `app.ts` sets the core hooks. `plugin-host` sets them
(`flagHooks`, `projectHooks`, `resumePageHooks`, `flowPublishHooks`, `projectAccessHooks`,
`eventDestinationHooks`, the domain and SSO provider hooks, `publishHooksFactory`), and only
when a plugin asks for the feature. A feature whose code is MIT but unwired (event streaming,
appearance, concurrency pools, project delete) is wired by the facade and gated on the plan flag
a plugin grants. Without plugins the fork behaves as upstream CE.

Some parts of the core check `edition === COMMUNITY` and do not go through a port. Those
checks are changed in `strip-ee.mjs`, never by hand, and each change keeps CE unchanged
without the plugin:

- `platform.service.ts`: `getPlan` merges the platform plan in CE, so plugin flags reach it.
- `flow-run-hooks.ts`: failure alerts run in CE too.
- `authorization-hooks.ts` (web): project roles follow the plan, not the edition.
- `user-service.ts`, `app-connection-service.ts`: project users include members when roles are enforced.
- `authentication-utils.ts`: allowed domains, the email sign-in switch and the sign-in methods follow the platform outside Cloud. Side effect without plugins: turning email sign-in off with no other method now returns 409.
- `use-sign-in-methods.ts` (web): self-hosted means the Enterprise or Community edition.
- `platform-worker-group.service.ts`: worker groups follow `plan.workerGroupsEnabled`, not the edition.
- `routes/platform/connections` (web): global connections follow `plan.globalConnectionsEnabled` only.
- `flow-run-hooks.ts`, the platform sidebar and the billing shell (web): AI credits are counted in CE, and the Usage screen unlocks when a plugin serves the billing info. The Billing screen stays hidden in CE and its routes lead to `/platform/usage`.
- `sign-in-form.tsx` (web): the forgot-password link shows when SMTP is configured.
- `AICenter` and the AI sidebar items (web): the Capabilities and Usage tabs open in CE, and the AI sub-items (Providers, Tiers, Capabilities, Usage) show in CE once a plugin grants `agentsEnabled`; `community-modules.ts` serves `/v1/ai-tools`, `/v1/personal-projects` and AI usage in CE. Global search keeps tiers and AI usage hidden in CE, as upstream.
- `public-routes.tsx` (web): `/templates` sends a visitor who is not signed in to the sign-in page first (`SignedInOnly`, `packages/web/src/librepieces/signed-in-only.tsx`), because the catalog needs a platform. The redirect wraps the route, not the page, so the page renders as upstream in tests.
- `authorization.ts`: the project ownership check tolerates a request whose authentication failed, so it returns the real error.
- `server.ts`: a root `onRequest` hook (`facade/helper/malformed-request.ts`) answers 400 to a path with control characters or a query with NUL, before any route reads them.

## Upstream docs that differ

The upstream `docs/` are kept as they are. Where they do not match the fork:

- SCIM with Entra ID names `SCIM_DEFAULT_PROJECT_ROLE`; the variable is `AP_SCIM_DEFAULT_PROJECT_ROLE`.
- `endpoints/overview.mdx`, `ai-capabilities.mdx`, `ai-usage.mdx` and `event-streaming.mdx` say Enterprise or Cloud only: here that means "with the plugin". Event streaming of the official piece events works in CE.
- The embed SDK is served by the instance at `<AP_FRONTEND_URL>/api/v1/plugins/embedding/sdk.js`, not from `cdn.activepieces.com`.

## Workers

- The worker is a separate process (`packages/server/worker`), as upstream; the api does not run jobs itself. Give it its own `AP_SSRF_ALLOW_LIST`: the worker reads only its own environment for event destinations.
- Set `AP_WORKER_CONCURRENCY` to 2 or more when agents are used. An agent run holds a slot while its tools run as nested jobs; with one slot the tool call waits 20 s and then fails with an error that names this setting.

## Branding

The fork does not present itself with the Activepieces name or logo. `strip-ee.mjs` sets the default theme's name to LibrePieces, points the default logos at files the web app serves (`/logo.svg`, `/full-logo.svg`) instead of `cdn.activepieces.com`, sets the page title and favicon, and swaps the default wordmark for `LibrePiecesWordmark` (`packages/web/src/librepieces/brand.tsx`). The images in `packages/web/public` come from `tools/librepieces/overlay`. `rebrand.mjs` (run by strip-ee) replaces the product name in UI texts, translation values and server messages; strings that name Activepieces' own services are kept (`KEEP_KEYS`). Code identifiers (`@activepieces/*`) and the Activepieces Inc. copyright notice stay. The facade flags hook turns `SHOW_COMMUNITY` off, which hides the links to the Activepieces community (support forum, translations, piece requests), and nulls the upstream privacy and terms URLs. The Health page reads the latest version from this repository's `main` `package.json`.

## Privacy

By default the fork sends nothing to Activepieces services. The changes are
applied by `strip-ee.mjs`, so they come back on every update:

| What | Fork default | To turn it back on |
|---|---|---|
| Product telemetry (PostHog: backend, frontend, `/ingest` proxy) | no token, nothing is sent | `AP_POSTHOG_PROJECT_TOKEN=<token>` and `AP_TELEMETRY_ENABLED=true` |
| Template telemetry | off (follows the same option; without a platform it sends nothing) | `AP_TELEMETRY_ENABLED=true` |
| Brand images (`cdn.activepieces.com/brand`, `activepieces.com/favicon.ico`) | served by the web app | not applicable |
| "Cloud" OAuth2 apps (`secrets.activepieces.com`) | `cloudAuthEnabled=false` on new platforms | column `platform.cloudAuthEnabled` |

These stay on because the product depends on them; each one says how to turn it off:

| Call | Destination | How to turn it off |
|---|---|---|
| Pieces sync | `cloud.activepieces.com/api/v1/pieces` | `AP_PIECES_SYNC_MODE=NONE` |
| Community templates | `cloud.activepieces.com/api/v1/templates` | no switch |
| AI model catalog | `cdn.activepieces.com/ai/*` | no switch |
| Piece bundles from the CDN | `cdn.activepieces.com/pieces/bundled` | already off (`AP_USE_CDN_FOR_BUNDLES=false`) |

License-key metering (runs per day, infrastructure report, chat messages) lived in
the Enterprise code and left with it.

## Frontend

The web app only depended on Enterprise code through the `ee-embed-sdk` package: the
`postMessage` protocol between the embedded app and the page that hosts it. The fork
has its own package, `packages/librepieces/embed-sdk`, written from how the web app and
the e2e tests (`packages/tests-e2e/pages/embed*.page.ts`) use it. It keeps the name
`ee-embed-sdk`, so no web file changes: `strip-ee.mjs` only swaps the workspace path
and the aliases (tsconfig and vite).

After running the scripts for an update, write the lock with
`bun install --ignore-scripts`. The `redis-memory-server` postinstall fails on some
machines, and when it fails bun does not save `bun.lock`.

## Running locally (CE)

Tested end to end: sign-in, builder, a flow with a webhook and a code step run by the worker.

- **A real Redis.** `MEMORY` mode depends on `redis-memory-server`, which does not install on Windows. Any local Redis works (for example `apt install redis-server` in WSL).
- **A local `.env.dev` only fills in what you do not set.** If it has `AP_QUEUE_MODE=MEMORY`, that forces in-memory Redis: set `AP_QUEUE_MODE=` to empty. Also set `AP_POSTHOG_PROJECT_TOKEN=` to empty if the file carries a token.
- **api:** `AP_EDITION=ce AP_ENVIRONMENT=dev AP_DB_TYPE=PGLITE AP_REDIS_URL=redis://127.0.0.1:6379 AP_ENCRYPTION_KEY=<openssl rand -hex 16> AP_JWT_SECRET=<secret> AP_FRONTEND_URL=http://localhost:4200 AP_PIECES_SYNC_MODE=NONE AP_DEV_PIECES=webhook,http,delay,data-mapper` and `tsx packages/server/api/src/bootstrap.ts`.
- **worker:** needs `packages/server/sandbox` and `packages/server/utils` built (`tsc -p tsconfig.lib.json` in each), the engine (`node packages/server/engine/esbuild.config.mjs`), `AP_WORKER_TOKEN` (a `{type: 'WORKER'}` JWT signed with `AP_JWT_SECRET`, see the `token` command in `packages/cli`), `AP_DENO_PATH` (the `deno.exe` of the `deno` package in `node_modules`) and `bun` on the PATH for the code step.
- **web:** `vite` in `packages/web`, port 4200, proxying the api on 3000. Seed user: `dev@ap.com`.
- `GET /v1/platform-billing/info` returns 404 on CE, as upstream does (the module only exists in Cloud/EE), unless the `usage` plugin serves it.
- **Pieces catalog:** `AP_PIECES_SYNC_MODE=OFFICIAL_AUTO` (the upstream default, kept) downloads the public metadata from `cloud.activepieces.com`; the first sync brings about 18 thousand versions in the background, and the catalog is usable within minutes. A piece's code comes from the npm registry when it runs. `NONE` turns it off (only the local pieces from `AP_DEV_PIECES` remain). `AP_DEV_PIECES` adds local pieces to the catalog; it does not restrict it.
- On Windows, installing a piece from the registry to run it fails upstream too (`Invalid filter path pieces\\...`): run flows that use registry pieces on Linux or Docker.
- **Dev pieces must be built.** A name in `AP_DEV_PIECES` only loads when its `dist` exists: `turbo run build --filter=@activepieces/piece-<name>`.
- On Windows in `AP_ENVIRONMENT=dev`, a publish or a piece dropdown sometimes fails with `EPERM ... rename ... cache\v15\common\main.js`: each sandbox reinstalls the engine in dev mode and Windows refuses to rename over an open file. Retrying works; Linux and Docker are not affected.

## Tests

The strip removes the tests of the removed EE/Cloud code (`test/integration/{ee,cloud}`, `test/unit/ee`, `test/unit/app/ee` except the model tiers fixture) and the CE tests of features the fork leaves to plugins (agent runs, managed AI keys). The `test`/`test-api` scripts and the CI matrix then run only CE + unit. The telemetry tests run with an explicit `AP_POSTHOG_PROJECT_TOKEN`, because the fork has no default token.

Community defaults the MIT tests required (upstream CE had this behaviour through the EE code present in the build):

- **API keys:** `sk-` keys in the `api_key` table authenticate (sha256 of the secret). There is no screen to create them; a plugin can replace the `identityPort`. Keys created upstream use another hash and do not work here.
- **Project access:** the core model (`applyProjectsAccessFilters`): a platform admin is Admin and a platform operator is Editor in every project, personal ones included (as the upstream "Structure projects" guide says), a personal project belongs to its owner otherwise, a team project goes through `project_member` and the role's permissions (`project_role`). `isEnforced()` stays `false`, as on CE.
- **Team projects:** creating one respects `plan.billedTeamProjectsLimit` (402 `FEATURE_DISABLED`) and returns 201.
- **Removing a user:** their personal project passes to the platform owner and is marked deleted, its flows are deleted, and the `HARD_DELETE_PROJECT` job removes the row once no flow is left.
- **Concurrency pools:** read from the Redis cache and, when missing, from `project.poolId` / `concurrency_pool`.

On Windows: `node <vitest> run --config tools/librepieces/vitest.api.win.config.ts integration/ce` from `packages/server/api` (the upstream `include` uses an absolute path with `\` and does not match). Use `AP_REDIS_TYPE=STANDALONE`, a Redis db just for the tests (`AP_REDIS_DB`), clear it first, and `--maxWorkers=3`. Even so, about 45 queue and execution tests also fail upstream on this platform (the piece installer builds `pieces\...` with `\`, queue timings).

## Syncing with upstream

The base is always `transform(upstream snapshot) + our own paths`. There is never a git merge with upstream, so its history (which holds the EE code) never enters this repository.

- `tools/librepieces/sync-upstream.mjs --upstream <upstream clone> --ref <branch|tag|sha>` deletes everything that is not ours, writes the upstream files through a temporary index of the upstream clone (no upstream git object enters this repository), runs `strip-ee`, `bun install` and `rewrite-imports`, and checks: no EE path, the scripts are idempotent, every import of the LibrePieces layer resolves. It records the source version in `UPSTREAM`. It does not commit.
- `tools/librepieces/owned-paths.json` lists our own paths (kept as they are) and the forbidden ones. If upstream ever ships files under one of our paths, the sync stops.
- Entities: `entities.lock.json` holds the hash of the MIT migrations and of the generators. If it changes, the sync requires `--regen-entities`, which runs `schema-tool` (PGlite, `AP_DB_TYPE=PGLITE`) and `generate-entities`. On Windows, `--install-ignore-scripts` skips the failing postinstall, but then the `sqlite3` binary has to be copied in by hand to regenerate.
- `.github/workflows/librepieces-sync.yml` runs every Monday (or by hand), in two modes. **release**: takes the newest upstream release (highest `X.Y.Z`; a hotfix counts, an `rc` does not) and, if it is new, opens or updates a single PR on the `librepieces/upstream-sync` branch, with one consolidated commit whose message carries every upstream commit message between the two versions, and the changelog in the PR body. A release that lacks more upstream commits than it adds is older than the base: it opens no PR, and the next release moves the base forward. **canary**: runs the transform on upstream `main` without opening a PR; if it fails it opens the `upstream-canary-failed` issue, which closes itself once it passes again. A failed release opens `upstream-sync-failed`. A PR opened with the default Actions token does not trigger CI: set the `LIBREPIECES_SYNC_TOKEN` secret (an app token or a fine-grained token with contents and pull requests) so CI runs on the PR.
- Validated: on the first snapshot (upstream `21950f9`), the result is identical to the committed base (only `UPSTREAM` is new), including `bun.lock` and the 24 regenerated entities.
- Workflows: of the upstream ones only `ci.yml` stays; the others deploy, release, or close PRs from people outside their team. `CODEOWNERS` and their bounty-program issue template are removed too.
- Repository files: `README.md`, `SECURITY.md` and the icon (`.github/librepieces/`) come from `tools/librepieces/overlay`, which `strip-ee` copies over the upstream ones on every run. To change them, edit the overlay.
- License (`tools/librepieces/license-guard.mjs`): the upstream root `LICENSE` defines what is EE, so the approved text is recorded in `license.lock.json`; if it changes, the sync stops with exit code 3 and the workflow opens the `license-changed` issue (review it, adjust `strip-ee`, run with `--accept-license`). Between the previous version (`UPSTREAM`) and the new one, it reports new or changed license files, `package.json` `license` fields that are not MIT or that changed, new folders named `ee`, and new lines with license or restriction wording (translations are skipped). If it finds anything, the PR opens as a draft with the `license-review` label. On releases 0.93→0.94 and 0.94→0.95 it found nothing; on 0.92→0.93, two UI strings that mention "Enterprise license".
- Globals: upstream's api only compiles with the DOM lib because its EE SAML code imported `samlify`, whose `@xmldom/xmldom` types reference it; without it `response.json()` returns `unknown` and `piece-sync-service.ts` fails to build. `upstream-globals.d.ts` restores the DOM lib so upstream code keeps the types it was written against.
- The 8 folders named `ee` outside the two covered ones (for example `packages/core/shared/src/lib/ee`, `packages/server/worker/src/lib/execute/jobs/ee`) are MIT under the wording of `LICENSE` and carry no license header or notice (checked on 2026-12-28).
