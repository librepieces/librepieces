#!/usr/bin/env node
// Removes everything licensed under the Activepieces Enterprise license and the
// build wiring that points at it. Idempotent: safe to run on a tree already stripped.
//
// Usage: node tools/librepieces/strip-ee.mjs [repoRoot]
//
// Each step reports "changed" or "ok". A step whose anchor text is not found
// and was not already applied reports "MISSING": upstream moved something and
// the step needs updating. The script exits 1 if any step is MISSING.

import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] ?? '.')
const p = (...a) => path.join(root, ...a)
const results = []

// Directories covered by the Enterprise license (see upstream LICENSE).
const EE_PATHS = [
    'packages/ee',
    'packages/server/api/src/app/ee',
    '.github/workflows/publish-embed-sdk.yml',
]

for (const rel of EE_PATHS) {
    if (fs.existsSync(p(rel))) {
        fs.rmSync(p(rel), { recursive: true, force: true })
        results.push(['changed', `removed ${rel}`])
    }
    else {
        results.push(['ok', `absent ${rel}`])
    }
}

// Tests of the removed EE/Cloud code. The model-tier fixture is plain test data the CE tests import.
const EE_TEST_PATHS = [
    'packages/server/api/test/integration/ee',
    'packages/server/api/test/integration/cloud',
    'packages/server/api/test/unit/ee',
    'packages/server/api/test/unit/app/agent/agent-compaction.test.ts',
    // CE tests of features the fork leaves to plugins (agent runs, managed AI keys).
    'packages/server/api/test/integration/ce/agent/agent-run-endpoint.test.ts',
    'packages/server/api/test/integration/ce/agent/agent-run-worker-handoff.test.ts',
    'packages/server/api/test/integration/ce/ai-provider/managed-provider-key-race.test.ts',
]
const EE_TEST_TREE = 'packages/server/api/test/unit/app/ee'
const EE_TEST_KEEP = new Set(['agent/model-tier-fixture.ts'])

for (const rel of EE_TEST_PATHS) {
    if (fs.existsSync(p(rel))) {
        fs.rmSync(p(rel), { recursive: true, force: true })
        results.push(['changed', `removed ${rel}`])
    }
    else {
        results.push(['ok', `absent ${rel}`])
    }
}

function pruneTree(dir, base) {
    if (!fs.existsSync(dir)) return 0
    let removed = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name)
        const rel = path.relative(base, full).split(path.sep).join('/')
        if (e.isDirectory()) {
            removed += pruneTree(full, base)
            if (fs.readdirSync(full).length === 0) fs.rmdirSync(full)
        }
        else if (!EE_TEST_KEEP.has(rel)) {
            fs.rmSync(full)
            removed++
        }
    }
    return removed
}
const prunedTests = pruneTree(p(EE_TEST_TREE), p(EE_TEST_TREE))
results.push([prunedTests > 0 ? 'changed' : 'ok', `${EE_TEST_TREE}: removed ${prunedTests} file(s), kept fixtures`])

// Text edits: [file, description, regex-or-string to remove/replace, replacement, appliedCheck]
// appliedCheck(text) returns true when the edit is already in place.
const EDITS = [
    ['package.json', 'api tests: CE only', 'test-ce test-ee test-cloud --filter=api', 'test-ce --filter=api', t => !t.includes('test-ce test-ee test-cloud')],
    ['packages/server/api/package.json', 'test script: CE only', '"test": "npm run test-ce && npm run test-ee && npm run test-cloud",', '"test": "npm run test-ce",', t => t.includes('"test": "npm run test-ce",')],
    ['.github/workflows/ci.yml', 'CI matrix: CE + unit', "          - name: cloud\n            tasks: test-cloud\n          - name: ee, unit, migrations\n            tasks: test-ee test-unit check-migrations\n", "          - name: unit, migrations\n            tasks: test-unit check-migrations\n", t => !t.includes('tasks: test-cloud')],
    ['.github/workflows/ci.yml', 'CI runs in the fork repository', "if: github.repository == 'activepieces/activepieces'", "if: github.repository == 'librepieces/librepieces'", t => t.includes("if: github.repository == 'librepieces/librepieces'")],
    ['package.json', 'embed-sdk workspace is the LibrePieces one', '"packages/ee/embed-sdk",', '"packages/librepieces/embed-sdk",', t => t.includes('"packages/librepieces/embed-sdk",')],
    ['package.json', 'lint filter', / --filter=ee-embed-sdk/g, '', t => !t.includes('--filter=ee-embed-sdk')],
    ['turbo.json', 'bundle task', /\n {4}"ee-embed-sdk#bundle": \{[\s\S]*?"cache": false\n {4}\},/, '', t => !t.includes('ee-embed-sdk#bundle')],
    ['knip.json', 'ignored workspace', /\n\s*"packages\/ee\/embed-sdk",/, '', t => !t.includes('packages/ee/embed-sdk')],
    ['tsconfig.base.json', 'ee path aliases', /\n\s*"(@activepieces\/ee-auth|@activepieces\/ee\/billing\/ui|@ee\/\*|ee-embed-sdk)": \[[^\]]*\],/g, '', t => !/packages\/ee\//.test(t)],
    ['Dockerfile', 'cleanup rm list', 'packages/web packages/cli packages/tests-e2e packages/ee &&', 'packages/web packages/cli packages/tests-e2e &&', t => !t.includes('packages/tests-e2e packages/ee')],
    ['Dockerfile', 'comment', 'web/cli/tests-e2e/embed-sdk', 'web/cli/tests-e2e', t => !t.includes('tests-e2e/embed-sdk')],
    ['packages/web/tsconfig.app.json', 'path alias to the LibrePieces embed protocol', '"../../packages/ee/embed-sdk/src"', '"../../packages/librepieces/embed-sdk/src"', t => t.includes('"../../packages/librepieces/embed-sdk/src"')],
    ['packages/web/tsconfig.spec.json', 'path alias to the LibrePieces embed protocol', '"../../packages/ee/embed-sdk/src"', '"../../packages/librepieces/embed-sdk/src"', t => t.includes('"../../packages/librepieces/embed-sdk/src"')],
    ['packages/web/vite.config.mts', 'vite alias to the LibrePieces embed protocol', "'../../packages/ee/embed-sdk/src'", "'../../packages/librepieces/embed-sdk/src'", t => t.includes("'../../packages/librepieces/embed-sdk/src'")],
    ['tools/scripts/pr-tier.ts', 'app code prefixes', "'packages/ee/', ", '', t => !t.includes("'packages/ee/'")],
    ['tools/repoint-to-core.mjs', 'roots', "'packages/ee', ", '', t => !t.includes("'packages/ee'")],
    ['tools/repoint-to-core.mjs', 'comment', 'across server/web/ee', 'across server/web', t => !t.includes('server/web/ee')],
    ['tools/repoint-to-core.mjs.bak', 'roots', ", 'packages/ee']", ']', t => !t.includes("'packages/ee'")],
    ['LICENSE', 'enterprise clause', /\* All content that resides under the "packages\/ee\/"[^\n]*\n/, '', t => !t.includes('packages/ee/LICENSE')],
    ['LICENSE', 'mit clause wording', '* Content outside of the above mentioned directories or restrictions above is available under', '* All other content is available under', t => !t.includes('above mentioned directories')],
    ['packages/server/utils/test/posthog-config.test.ts', 'no built-in PostHog token',
        "    it('uses the built-in token when AP_POSTHOG_PROJECT_TOKEN is unset', () => {\n        vi.stubEnv('AP_POSTHOG_PROJECT_TOKEN', undefined)\n\n        expect(posthogConfig.projectToken()).toBe(posthogConfig.meteringProjectToken)",
        "    it('turns PostHog off when AP_POSTHOG_PROJECT_TOKEN is unset', () => {\n        vi.stubEnv('AP_POSTHOG_PROJECT_TOKEN', undefined)\n\n        expect(posthogConfig.projectToken()).toBeNull()",
        t => t.includes("turns PostHog off when AP_POSTHOG_PROJECT_TOKEN is unset")],
    ['packages/server/api/test/unit/app/helper/telemetry-cloud-only-events.test.ts', 'tests run with an operator-set PostHog token', /(\n    beforeEach\(\(\) => \{\n)/g, "$1        vi.stubEnv('AP_POSTHOG_PROJECT_TOKEN', 'phc_test')\n", t => t.includes("'phc_test'")],
    ['packages/server/api/test/unit/app/helper/telemetry-identify-sign-up.test.ts', 'tests run with an operator-set PostHog token', /(\n    beforeEach\(\(\) => \{\n)/g, "$1        vi.stubEnv('AP_POSTHOG_PROJECT_TOKEN', 'phc_test')\n", t => t.includes("'phc_test'")],
    // Privacy defaults: nothing leaves the server for Activepieces' services unless the operator turns it on.
    ['packages/server/utils/src/posthog-config.ts', 'no default PostHog token', '        return DEFAULT_PROJECT_TOKEN\n', '        return null\n', t => !t.includes('return DEFAULT_PROJECT_TOKEN')],
    ['packages/server/api/src/app/helper/system/system.ts', 'telemetry off by default', "[AppSystemProp.TELEMETRY_ENABLED]: 'true',", "[AppSystemProp.TELEMETRY_ENABLED]: 'false',", t => t.includes("[AppSystemProp.TELEMETRY_ENABLED]: 'false',")],
    ['packages/server/api/src/app/server.ts', 'no /ingest proxy without a PostHog token', '    if (system.isApp()) {\n        const posthogIngestionHost', '    if (system.isApp() && !isNil(posthogConfig.projectToken())) {\n        const posthogIngestionHost', t => t.includes('if (system.isApp() && !isNil(posthogConfig.projectToken())) {')],
    ['packages/server/api/src/app/template/template-telemetry/template-telemetry.service.ts', 'no template telemetry without a platform',
        "    if (!isNil(platformId)) {\n        const enabled = await platformConfigurationService(log).isProductTelemetryEnabled({ platformId })\n        if (!enabled) {\n            log.debug('Product analytics is disabled, skipping template telemetry event')\n            return\n        }\n    }\n",
        "    if (isNil(platformId)) {\n        return\n    }\n    const enabled = await platformConfigurationService(log).isProductTelemetryEnabled({ platformId })\n    if (!enabled) {\n        log.debug('Product analytics is disabled, skipping template telemetry event')\n        return\n    }\n",
        t => t.includes('    if (isNil(platformId)) {\n        return\n    }\n    const enabled')],
    ['packages/server/api/src/app/platform/platform.service.ts', 'cloud OAuth2 apps off for new platforms', '            cloudAuthEnabled: true,\n            pinnedPieces: [],', '            cloudAuthEnabled: false,\n            pinnedPieces: [],', t => t.includes('            cloudAuthEnabled: false,\n            pinnedPieces: [],')],
    ['packages/server/api/src/main.ts', 'plugin host import', "import { setupServer } from './app/server'\n", "import { librePieces } from './app/librepieces/plugin-host'\nimport { setupServer } from './app/server'\n", t => t.includes("import { librePieces } from './app/librepieces/plugin-host'")],
    ['packages/server/api/src/main.ts', 'plugin host wraps database init', 'fn: async () => initializeDatabase({ runMigrations: true }),', 'fn: async () => librePieces.withPlugins(() => initializeDatabase({ runMigrations: true })),', t => t.includes('librePieces.withPlugins(')],
    // Plugin features: in the Community edition the core skips the plan port and the failure alert; these keep the same default and let plugins take over.
    ['packages/server/api/src/app/platform/platform.service.ts', 'plan port reaches the platform plan in every edition',
        '        return {\n            ...OPEN_SOURCE_PLAN,\n        }\n    }\n    return platformPlanService(log).getOrCreateForPlatform(platform.id)',
        '        return {\n            ...OPEN_SOURCE_PLAN,\n            ...(await platformPlanService(log).getOrCreateForPlatform(platform.id)),\n        }\n    }\n    return platformPlanService(log).getOrCreateForPlatform(platform.id)',
        t => t.includes('            ...(await platformPlanService(log).getOrCreateForPlatform(platform.id)),\n')],
    ['packages/server/api/src/app/flows/flow-run/flow-run-hooks.ts', 'failure alerts reach the alerts facade in every edition',
        '            if (paidEditions) {\n                await alertsService(log).sendAlertOnRunFinish({',
        '            if (paidEditions || system.getEdition() === ApEdition.COMMUNITY) {\n                await alertsService(log).sendAlertOnRunFinish({',
        t => t.includes('if (paidEditions || system.getEdition() === ApEdition.COMMUNITY) {')],
    ['packages/web/src/hooks/authorization-hooks.ts', 'project roles gate on the plan, not the edition (import)', "import { ApEdition, ApFlagId, PlatformRole } from '@activepieces/shared';", "import { ApFlagId, PlatformRole } from '@activepieces/shared';", t => t.includes("import { ApFlagId, PlatformRole } from '@activepieces/shared';")],
    ['packages/web/src/hooks/authorization-hooks.ts', 'project roles gate on the plan, not the edition (query)', '    enabled:\n      !isNil(edition) && edition !== ApEdition.COMMUNITY && !isNil(platformId),', '    enabled: !isNil(edition) && !isNil(platformId),', t => t.includes('    enabled: !isNil(edition) && !isNil(platformId),')],
    ['packages/web/src/hooks/authorization-hooks.ts', 'project roles gate on the plan, not the edition (check)', '    if (isLoading || edition === ApEdition.COMMUNITY) {', '    if (isLoading) {', t => !t.includes('    if (isLoading || edition === ApEdition.COMMUNITY) {')],
    ['packages/web/src/hooks/authorization-hooks.ts', 'project roles gate on the plan, not the edition (projects)', '  const rolesApply =\n    !isNil(edition) &&\n    edition !== ApEdition.COMMUNITY &&\n    platform.plan.projectRolesEnabled &&\n    !isPrivileged;', '  const rolesApply =\n    !isNil(edition) && platform.plan.projectRolesEnabled && !isPrivileged;', t => t.includes('    !isNil(edition) && platform.plan.projectRolesEnabled && !isPrivileged;')],
    ['packages/server/api/src/app/user/user-service.ts', 'project users include members when roles are enforced (import)', "import { platformPlanService } from '../librepieces/facade/platform/platform-plan/platform-plan.service'\n", "import { editionRequiresRbac } from '../librepieces/facade/authentication/project-role/rbac-middleware'\nimport { platformPlanService } from '../librepieces/facade/platform/platform-plan/platform-plan.service'\n", t => t.includes("import { editionRequiresRbac } from '../librepieces/facade/authentication/project-role/rbac-middleware'")],
    ['packages/server/api/src/app/user/user-service.ts', 'project users include members when roles are enforced', '    if (edition === ApEdition.COMMUNITY) {\n        return platformAdmins', '    if (edition === ApEdition.COMMUNITY && !editionRequiresRbac()) {\n        return platformAdmins', t => t.includes('    if (edition === ApEdition.COMMUNITY && !editionRequiresRbac()) {')],
    ['packages/server/api/src/app/app-connection/app-connection-service/app-connection-service.ts', 'connection owners include members when roles are enforced (import)', "import { projectMemberService } from '../../librepieces/facade/projects/project-members/project-member.service'\n", "import { editionRequiresRbac } from '../../librepieces/facade/authentication/project-role/rbac-middleware'\nimport { projectMemberService } from '../../librepieces/facade/projects/project-members/project-member.service'\n", t => t.includes("import { editionRequiresRbac } from '../../librepieces/facade/authentication/project-role/rbac-middleware'")],
    ['packages/server/api/src/app/app-connection/app-connection-service/app-connection-service.ts', 'connection owners include members when roles are enforced', '        if (edition === ApEdition.COMMUNITY) {\n            return platformAdmins', '        if (edition === ApEdition.COMMUNITY && !editionRequiresRbac()) {\n            return platformAdmins', t => t.includes('        if (edition === ApEdition.COMMUNITY && !editionRequiresRbac()) {')],
    ['packages/server/api/src/app/authentication/authentication-utils.ts', 'self-hosted sign-in: allowed domains follow the plan', "        const edition = system.getEdition()\n        if (edition === ApEdition.COMMUNITY) {\n            return\n        }\n        const platform = await platformService(log).getOneWithPlanOrThrow(platformId)", "        const platform = await platformService(log).getOneWithPlanOrThrow(platformId)", t => !t.includes("        if (edition === ApEdition.COMMUNITY) {\n            return\n        }\n        const platform = await platformService(log).getOneWithPlanOrThrow(platformId)")],
    ['packages/server/api/src/app/authentication/authentication-utils.ts', 'self-hosted sign-in: email sign-in switch outside Cloud', '        if (edition !== ApEdition.ENTERPRISE) {', '        if (edition === ApEdition.CLOUD) {', t => !t.includes('        if (edition !== ApEdition.ENTERPRISE) {')],
    ['packages/server/api/src/app/authentication/authentication-utils.ts', 'self-hosted sign-in: methods follow the platform', "        if (edition === ApEdition.COMMUNITY) {\n            return { email: true, google: false, sso: false }\n        }\n", '', t => !t.includes('return { email: true, google: false, sso: false }')],
    ['packages/web/src/app/routes/platform/security/sso/use-sign-in-methods.ts', 'self-hosted is any non-Cloud edition', 'const selfHosted = edition === ApEdition.ENTERPRISE;', 'const selfHosted = edition !== ApEdition.CLOUD;', t => t.includes('const selfHosted = edition !== ApEdition.CLOUD;')],
    ['packages/web/src/app/guards/index.tsx', 'plugin routes import', "import { shellHandles } from '@/lib/shell-handle';\n", "import { shellHandles } from '@/lib/shell-handle';\nimport { pluginRoutes } from '@/librepieces';\n", t => t.includes("import { pluginRoutes } from '@/librepieces';")],
    ['packages/web/src/app/guards/index.tsx', 'plugin routes in the shell', '  ...templateRoutes,\n  {', '  ...templateRoutes,\n  ...pluginRoutes,\n  {', t => t.includes('  ...pluginRoutes,\n')],
    ['packages/web/src/app/components/sidebar/app-nav.tsx', 'plugin menu import', "import { cn } from '@/lib/utils';\n", "import { cn } from '@/lib/utils';\nimport { PluginNavItems } from '@/librepieces';\n", t => t.includes("import { PluginNavItems } from '@/librepieces';")],
    ['packages/web/src/app/components/sidebar/app-nav.tsx', 'plugin menu items', '          <AllItemsNavItems />\n', '          <AllItemsNavItems />\n          <PluginNavItems />\n', t => t.includes('<PluginNavItems />')],
    ['packages/web/src/styles.css', 'tailwind scans plugin bundles', "@import 'tailwindcss';\n", "@import 'tailwindcss';\n@source '../../librepieces/plugins/installed';\n", t => t.includes("@source '../../librepieces/plugins/installed';")],
    ['packages/web/vite.config.mts', 'plugin bundles share the host React', "      dedupe: [\n        '@codemirror/state',", "      dedupe: [\n        'react',\n        'react-dom',\n        '@codemirror/state',", t => t.includes("      dedupe: [\n        'react',\n")],
    // Branding: the fork does not show the Activepieces name or logo, and loads no image from their servers.
    ['packages/core/shared/src/lib/core/common/brand-logos.ts', 'LibrePieces logos served by the web app',
        "    fullLogoUrl: 'https://cdn.activepieces.com/brand/full-logo.png',\n    favIconUrl: 'https://cdn.activepieces.com/brand/logo.svg',\n    logoIconUrl: 'https://cdn.activepieces.com/brand/logo.svg',",
        "    fullLogoUrl: '/full-logo.svg',\n    favIconUrl: '/logo.svg',\n    logoIconUrl: '/logo.svg',",
        t => t.includes("fullLogoUrl: '/full-logo.svg',")],
    ['packages/server/api/src/app/flags/theme.ts', 'LibrePieces site name', "    websiteName: 'Activepieces',", "    websiteName: 'LibrePieces',", t => t.includes("websiteName: 'LibrePieces',")],
    ['packages/web/vite.config.mts', 'LibrePieces page title', "const AP_TITLE = 'Activepieces';", "const AP_TITLE = 'LibrePieces';", t => t.includes("const AP_TITLE = 'LibrePieces';")],
    ['packages/web/vite.config.mts', 'favicon served by the web app', "const AP_FAVICON = 'https://activepieces.com/favicon.ico';", "const AP_FAVICON = '/favicon.ico';", t => t.includes("const AP_FAVICON = '/favicon.ico';")],
    ['packages/web/src/components/custom/full-logo.tsx', 'LibrePieces wordmark', "import { ActivepiecesWordmark } from './activepieces-wordmark';", "import { LibrePiecesWordmark as ActivepiecesWordmark } from '../../librepieces/brand';", t => t.includes("from '../../librepieces/brand';")],
]

for (const [rel, desc, find, replace, applied] of EDITS) {
    const label = `${rel}: ${desc}`
    if (!fs.existsSync(p(rel))) {
        results.push(['ok', `${label} (file absent)`])
        continue
    }
    const before = fs.readFileSync(p(rel), 'utf8')
    if (applied(before)) {
        results.push(['ok', label])
        continue
    }
    const after = before.replace(find, replace)
    if (after === before) {
        results.push(['MISSING', label])
        continue
    }
    fs.writeFileSync(p(rel), after)
    results.push(applied(after) ? ['changed', label] : ['MISSING', `${label} (partially applied)`])
}

// Migrations that lived in app/ee/database were Enterprise-licensed. On the
// Community path they were no-ops (UnifyCommunityWithEnterprise creates the same
// tables), so they are dropped from the list instead of being rewritten.
// TypeORM ignores names recorded in the database that are not in the list.
{
    const rel = 'packages/server/api/src/app/database/postgres-connection.ts'
    const label = `${rel}: drop Enterprise migrations`
    if (!fs.existsSync(p(rel))) {
        results.push(['MISSING', `${label} (file absent)`])
    }
    else {
        const before = fs.readFileSync(p(rel), 'utf8')
        const IMPORT_RE = /^import \{ (\w+) \} from '\.\.\/(?:ee|librepieces\/facade)\/database\/migrations\/[^']+'\n/gm
        const names = [...before.matchAll(IMPORT_RE)].map((m) => m[1])
        if (names.length === 0) {
            results.push(['ok', label])
        }
        else {
            let after = before.replace(IMPORT_RE, '')
            const leftovers = []
            for (const name of names) {
                const entry = new RegExp(`\\n[ \\t]*${name},[ \\t]*(?=\\n)`, 'g')
                const count = (after.match(entry) ?? []).length
                after = after.replace(entry, '')
                if (count !== 1 || new RegExp(`\\b${name}\\b`).test(after)) leftovers.push(name)
            }
            if (leftovers.length > 0) {
                results.push(['MISSING', `${label} (unexpected use of ${leftovers.join(', ')})`])
            }
            else {
                fs.writeFileSync(p(rel), after)
                results.push(['changed', `${label} (${names.length} removed)`])
            }
        }
    }
}

// Upstream's own project automation (deploys, releases, PR policy, their teams) does not apply
// to the fork. Only the workflows listed here survive; ours are named librepieces-*.
{
    const WORKFLOWS_DIR = '.github/workflows'
    const KEEP_WORKFLOWS = new Set(['ci.yml'])
    if (fs.existsSync(p(WORKFLOWS_DIR))) {
        const dropped = fs.readdirSync(p(WORKFLOWS_DIR))
            .filter((f) => !KEEP_WORKFLOWS.has(f) && !f.startsWith('librepieces-'))
        for (const f of dropped) fs.rmSync(p(WORKFLOWS_DIR, f), { force: true })
        results.push([dropped.length > 0 ? 'changed' : 'ok', `${WORKFLOWS_DIR}: keep ${[...KEEP_WORKFLOWS].join(', ')} and librepieces-* (${dropped.length} removed)`])
    }
    const AUTOMATION_TESTS = [
        'packages/server/worker/test/lib/evals/workflow-paths.test.ts',
        'tools/scripts/pr-tier.test.ts',
    ]
    for (const rel of AUTOMATION_TESTS) {
        if (fs.existsSync(p(rel))) {
            fs.rmSync(p(rel), { force: true })
            results.push(['changed', `removed ${rel}`])
        }
        else {
            results.push(['ok', `absent ${rel}`])
        }
    }
    const CODEOWNERS = '.github/CODEOWNERS'
    if (fs.existsSync(p(CODEOWNERS))) {
        fs.rmSync(p(CODEOWNERS), { force: true })
        results.push(['changed', `removed ${CODEOWNERS}`])
    }
    else {
        results.push(['ok', `absent ${CODEOWNERS}`])
    }
    const BOUNTY_TEMPLATE = '.github/ISSUE_TEMPLATE/mcp_bounty.md'
    if (fs.existsSync(p(BOUNTY_TEMPLATE))) {
        fs.rmSync(p(BOUNTY_TEMPLATE), { force: true })
        results.push(['changed', `removed ${BOUNTY_TEMPLATE}`])
    }
    else {
        results.push(['ok', `absent ${BOUNTY_TEMPLATE}`])
    }
}

// The fork's own repository files (README, SECURITY, brand assets) live in tools/librepieces/overlay
// and are written over the upstream ones on every run.
{
    const OVERLAY_DIR = 'tools/librepieces/overlay'
    const listFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true })
        .flatMap((e) => e.isDirectory() ? listFiles(path.join(dir, e.name)) : [path.join(dir, e.name)])
    if (fs.existsSync(p(OVERLAY_DIR))) {
        for (const abs of listFiles(p(OVERLAY_DIR))) {
            const rel = path.relative(p(OVERLAY_DIR), abs).split(path.sep).join('/')
            const content = fs.readFileSync(abs)
            const current = fs.existsSync(p(rel)) ? fs.readFileSync(p(rel)) : null
            if (current !== null && current.equals(content)) {
                results.push(['ok', `overlay ${rel}`])
            }
            else {
                fs.mkdirSync(path.dirname(p(rel)), { recursive: true })
                fs.writeFileSync(p(rel), content)
                results.push(['changed', `overlay ${rel}`])
            }
        }
    }
    else {
        results.push(['MISSING', `${OVERLAY_DIR} not found`])
    }
}

for (const [status, msg] of results) console.log(`${status.padEnd(8)} ${msg}`)
const missing = results.filter(r => r[0] === 'MISSING').length
if (missing > 0) {
    console.error(`\n${missing} step(s) could not be applied: upstream changed. Update tools/librepieces/strip-ee.mjs.`)
    process.exit(1)
}
