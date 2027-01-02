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
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
    ['packages/server/api/package.json', 'ws for plugin websockets', '"unpdf": "1.4.0",\n', '"unpdf": "1.4.0",\n    "ws": "8.18.3",\n', t => t.includes('"ws": "8.18.3",')],
    ['packages/server/api/package.json', '@types/ws for plugin websockets', '"@types/tinycolor2": "1.4.5",\n', '"@types/tinycolor2": "1.4.5",\n    "@types/ws": "8.18.1",\n', t => t.includes('"@types/ws": "8.18.1",')],
    ['packages/server/api/package.json', 'test script: CE only', '"test": "npm run test-ce && npm run test-ee && npm run test-cloud",', '"test": "npm run test-ce",', t => t.includes('"test": "npm run test-ce",')],
    ['.github/workflows/ci.yml', 'CI matrix: CE + unit', "          - name: cloud\n            tasks: test-cloud\n          - name: ee, unit, migrations\n            tasks: test-ee test-unit check-migrations\n", "          - name: unit, migrations\n            tasks: test-unit check-migrations\n", t => !t.includes('tasks: test-cloud')],
    ['.github/workflows/ci.yml', 'CI runs in the fork repository', "if: github.repository == 'activepieces/activepieces'", "if: github.repository == 'librepieces/librepieces'", t => t.includes("if: github.repository == 'librepieces/librepieces'")],
    ['.github/workflows/ci.yml', 'build-test fails fast when a task hangs', "  build-test:\n    runs-on: ubuntu-latest\n", "  build-test:\n    runs-on: ubuntu-latest\n    timeout-minutes: 90\n", t => t.includes("  build-test:\n    runs-on: ubuntu-latest\n    timeout-minutes: 90\n")],
    ['.github/workflows/ci.yml', 'build-test streams task output, logs runner memory and runs two tasks at a time', "npx turbo run typecheck build test $FILTERS --concurrency=100%\n", "(while sleep 60; do free -m | awk 'NR==2 { print \"runner memory: \" $3 \" of \" $2 \" MB used\" }'; done) &\n          trap 'kill $!' EXIT\n          npx turbo run typecheck build test $FILTERS --concurrency=2 --log-order=stream\n", t => t.includes('--concurrency=2 --log-order=stream\n')],
    ['package.json', 'embed-sdk workspace is the LibrePieces one', '"packages/ee/embed-sdk",', '"packages/librepieces/embed-sdk",', t => t.includes('"packages/librepieces/embed-sdk",')],
    ['package.json', 'lint filter', / --filter=ee-embed-sdk/g, '', t => !t.includes('--filter=ee-embed-sdk')],
    ['turbo.json', 'bundle task', /\n {4}"ee-embed-sdk#bundle": \{[\s\S]*?"cache": false\n {4}\},/, '', t => !t.includes('ee-embed-sdk#bundle')],
    ['knip.json', 'ignored workspace', /\n\s*"packages\/ee\/embed-sdk",/, '', t => !t.includes('packages/ee/embed-sdk')],
    ['tsconfig.base.json', 'ee path aliases', /\n\s*"(@activepieces\/ee-auth|@activepieces\/ee\/billing\/ui|@ee\/\*|ee-embed-sdk)": \[[^\]]*\],/g, '', t => !/packages\/ee\//.test(t)],
    ['Dockerfile', 'cleanup rm list', 'packages/web packages/cli packages/tests-e2e packages/ee &&', 'packages/web packages/cli packages/tests-e2e &&', t => !t.includes('packages/tests-e2e packages/ee')],
    ['Dockerfile', 'comment', 'web/cli/tests-e2e/embed-sdk', 'web/cli/tests-e2e', t => !t.includes('tests-e2e/embed-sdk')],
    ['Dockerfile', 'install the plugins in plugins.json before the build', '# Copy remaining source code (turbo config, etc.)\nCOPY . .\n', '# Copy remaining source code (turbo config, etc.)\nCOPY . .\n\n# Install the LibrePieces plugins pinned in plugins.json; the web build bundles their pages\nRUN node packages/librepieces/plugins/install.mjs\n', t => t.includes('RUN node packages/librepieces/plugins/install.mjs')],
    ['.dockerignore', 'leave the local plugin installs out of the build context', '**/node_modules', '**/node_modules\npackages/librepieces/plugins/installed\npackages/librepieces/plugins/.cache\npackages/librepieces/plugins/plugins.local.json', t => t.includes('packages/librepieces/plugins/plugins.local.json')],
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
    ['packages/server/api/src/app/authentication/authentication-utils.ts', 'self-hosted sign-in: methods follow the platform when a plugin offers SSO', "        if (edition === ApEdition.COMMUNITY) {\n            return { email: true, google: false, sso: false }\n        }\n", "        if (edition === ApEdition.COMMUNITY && !ssoAvailability.isOffered()) {\n            return { email: true, google: false, sso: false }\n        }\n", t => t.includes('        if (edition === ApEdition.COMMUNITY && !ssoAvailability.isOffered()) {')],
    ['packages/server/api/src/app/authentication/authentication-utils.ts', 'self-hosted sign-in: methods follow the platform when a plugin offers SSO (import)', "import { telemetry } from '../helper/telemetry.utils'\n", "import { telemetry } from '../helper/telemetry.utils'\nimport { ssoAvailability } from '../librepieces/facade/authentication/sso-availability'\n", t => t.includes("import { ssoAvailability } from '../librepieces/facade/authentication/sso-availability'")],
    ['packages/web/src/app/routes/platform/security/sso/use-sign-in-methods.ts', 'self-hosted is the Enterprise or Community edition', 'const selfHosted = edition === ApEdition.ENTERPRISE;', 'const selfHosted =\n    edition === ApEdition.ENTERPRISE || edition === ApEdition.COMMUNITY;', t => t.includes('edition === ApEdition.ENTERPRISE || edition === ApEdition.COMMUNITY;')],
    ['packages/web/src/app/guards/index.tsx', 'plugin routes import', "import { shellHandles } from '@/lib/shell-handle';\n", "import { shellHandles } from '@/lib/shell-handle';\nimport { pluginRoutes } from '@/librepieces';\n", t => t.includes("import { pluginRoutes } from '@/librepieces';")],
    ['packages/web/src/app/guards/index.tsx', 'plugin routes in the shell', '  ...templateRoutes,\n  {', '  ...templateRoutes,\n  ...pluginRoutes,\n  {', t => t.includes('  ...pluginRoutes,\n')],
    ['packages/web/src/app/components/sidebar/app-nav.tsx', 'plugin menu import', "import { cn } from '@/lib/utils';\n", "import { cn } from '@/lib/utils';\nimport { PluginNavItems } from '@/librepieces';\n", t => t.includes("import { PluginNavItems } from '@/librepieces';")],
    ['packages/web/src/app/components/sidebar/app-nav.tsx', 'plugin menu items', '          <AllItemsNavItems />\n', '          <AllItemsNavItems />\n          <PluginNavItems />\n', t => t.includes('<PluginNavItems />')],
    ['packages/web/src/features/agents/agent-tools/mcp-tool-dialog/index.tsx', 'plugin MCP tool sources import', "} from '@/components/ui/dialog';\n", "} from '@/components/ui/dialog';\nimport { PluginAgentMcpDialog } from '@/librepieces';\n", t => t.includes("import { PluginAgentMcpDialog } from '@/librepieces';")],
    ['packages/web/src/features/agents/agent-tools/mcp-tool-dialog/index.tsx', 'plugin MCP tool sources: the manual dialog becomes one choice', '  return (\n    <Dialog open={showAddMcpDialog} onOpenChange={handleClose}>\n', '  const manual = (\n    <Dialog open={showAddMcpDialog} onOpenChange={handleClose}>\n', t => t.includes('  const manual = (\n    <Dialog open={showAddMcpDialog}')],
    ['packages/web/src/features/agents/agent-tools/mcp-tool-dialog/index.tsx', 'plugin MCP tool sources: the dialog offers them', '    </Dialog>\n  );\n}\n', '    </Dialog>\n  );\n\n  return (\n    <PluginAgentMcpDialog\n      open={showAddMcpDialog}\n      tools={tools}\n      editing={editingMcpTool}\n      onToolsUpdate={onToolsUpdate}\n      onClose={handleClose}\n      manual={manual}\n    />\n  );\n}\n', t => t.includes('      manual={manual}\n')],
    ['packages/server/worker/src/lib/execute/jobs/ee/agent/agent-mcp-client.ts', 'plugin MCP servers are reached on the internal API (import)', "import { z } from 'zod'\n", "import { z } from 'zod'\nimport { pluginMcp } from '../../../../librepieces/plugin-mcp'\n", t => t.includes("import { pluginMcp } from '../../../../librepieces/plugin-mcp'")],
    ['packages/server/worker/src/lib/execute/jobs/ee/agent/agent-mcp-client.ts', 'plugin MCP servers are reached on the internal API', '    const transport = mcpTransport.createTransport({ protocol: tool.protocol, serverUrl: tool.serverUrl, auth: tool.auth })\n', '    const transport = pluginMcp.transport({ tool }) ?? mcpTransport.createTransport({ protocol: tool.protocol, serverUrl: tool.serverUrl, auth: tool.auth })\n', t => t.includes('pluginMcp.transport({ tool }) ??')],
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
    // Wave 2 plugins: workers, global connections, usage.
    ['packages/server/api/src/app/workers/worker-groups/platform-worker-group.service.ts', 'worker groups gate on the plan port (import)',
        "import { platformPlanRepo } from '",
        "import { platformPlanRepo, platformPlanService } from '",
        t => t.includes("import { platformPlanRepo, platformPlanService } from '")],
    ['packages/server/api/src/app/workers/worker-groups/platform-worker-group.service.ts', 'worker groups gate on the plan port',
        "        const plan = await platformPlanRepo().findOne({\n            select: ['workerGroupsEnabled'],\n            where: { platformId },\n        })\n        const enabled = plan?.workerGroupsEnabled ?? false\n",
        "        const stored = await platformPlanRepo().findOne({\n            select: ['workerGroupsEnabled'],\n            where: { platformId },\n        })\n        const plan = await platformPlanService(log).getOrCreateForPlatform(platformId)\n        const enabled = (stored?.workerGroupsEnabled ?? false) || plan.workerGroupsEnabled\n",
        t => t.includes('        const enabled = (stored?.workerGroupsEnabled ?? false) || plan.workerGroupsEnabled\n')],
    ['packages/web/src/app/routes/platform/connections/index.tsx', 'global connections gate on the plan, not the edition',
        '  const globalEnabled = platform.plan.globalConnectionsEnabled && !isCommunity;',
        '  const globalEnabled = platform.plan.globalConnectionsEnabled;',
        t => t.includes('  const globalEnabled = platform.plan.globalConnectionsEnabled;')],
    ['packages/server/api/src/app/flows/flow-run/flow-run-hooks.ts', 'production run credits reach the billing provider in every edition',
        '        if (!paidEditions) {\n            return\n        }\n        if (flowRun.environment === RunEnvironment.PRODUCTION',
        '        if (!paidEditions && system.getEdition() !== ApEdition.COMMUNITY) {\n            return\n        }\n        if (flowRun.environment === RunEnvironment.PRODUCTION',
        t => t.includes('if (!paidEditions && system.getEdition() !== ApEdition.COMMUNITY) {')],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'usage page unlocks when billing info is served (import)',
        "import { platformHooks } from '@/hooks/platform-hooks';",
        "import { platformHooks } from '@/hooks/platform-hooks';\nimport { UsageServedProbe } from '@/librepieces/usage-served-probe';",
        t => t.includes("import { UsageServedProbe } from '@/librepieces/usage-served-probe';")],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'usage page unlocks when billing info is served (query)',
        '  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n',
        '  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n  const [usageServed, setUsageServed] = useState(false);\n  const markUsageServed = useCallback(() => setUsageServed(true), []);\n',
        t => t.includes('const [usageServed, setUsageServed] = useState(false);')],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'usage page unlocks when billing info is served (react import)',
        "import { matchPath } from 'react-router-dom';\n",
        "import { useCallback, useState } from 'react';\nimport { matchPath } from 'react-router-dom';\n",
        t => t.includes("import { useCallback, useState } from 'react';\n")],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'usage page unlocks when billing info is served (probe)',
        '  return (\n    <>\n      {groups.map((group) => (\n',
        '  return (\n    <>\n      {edition === ApEdition.COMMUNITY && (\n        <UsageServedProbe platformId={platform.id} onServed={markUsageServed} />\n      )}\n      {groups.map((group) => (\n',
        t => t.includes('<UsageServedProbe platformId={platform.id}')],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'usage page unlocks when billing info is served (item)',
        "          to: '/platform/usage',\n          label: t('Usage'),\n          icon: GaugeIcon,\n          locked: edition === ApEdition.COMMUNITY,",
        "          to: '/platform/usage',\n          label: t('Usage'),\n          icon: GaugeIcon,\n          locked: edition === ApEdition.COMMUNITY && !usageServed,",
        t => t.includes('locked: edition === ApEdition.COMMUNITY && !usageServed,')],
    ['packages/web/src/app/components/billing-page-shell.tsx', 'usage shell unlocks when billing info is served',
        "  lockTitle,\n  children,\n}: BillingPageShellProps) {\n  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n\n  return (\n    <LockedFeatureGuard\n      featureKey=\"BILLING\"\n      locked={edition === ApEdition.COMMUNITY}",
        "  lockTitle,\n  unlockWhenServed = false,\n  children,\n}: BillingPageShellProps) {\n  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n  const { platform } = platformHooks.useCurrentPlatform();\n  const probeCommunity = edition === ApEdition.COMMUNITY && unlockWhenServed;\n  const {\n    isSuccess: served,\n    isLoading,\n    failureCount,\n  } = billingQueries.usePlatformSubscription(platform.id, probeCommunity);\n\n  if (probeCommunity && isLoading && failureCount === 0) {\n    return (\n      <div className=\"h-full flex items-center justify-center w-full\">\n        <LoadingSpinner />\n      </div>\n    );\n  }\n\n  return (\n    <LockedFeatureGuard\n      featureKey=\"BILLING\"\n      locked={edition === ApEdition.COMMUNITY && !(unlockWhenServed && served)}",
        t => t.includes('if (probeCommunity && isLoading && failureCount === 0) {')],
    ['packages/web/src/app/components/billing-page-shell.tsx', 'usage shell unlocks when billing info is served (prop type)',
        'type BillingPageShellProps = BillingPageContentProps & {\n  lockTitle: string;\n};',
        'type BillingPageShellProps = BillingPageContentProps & {\n  lockTitle: string;\n  unlockWhenServed?: boolean;\n};',
        t => t.includes('unlockWhenServed?: boolean;')],
    ['packages/web/src/app/routes/platform/billing/index.tsx', 'usage tab unlocks when served',
        "    <BillingPageShell lockTitle={t('Unlock Billing & Usage')}>\n      {({ platform, info }) => <UsageTab",
        "    <BillingPageShell lockTitle={t('Unlock Billing & Usage')} unlockWhenServed>\n      {({ platform, info }) => <UsageTab",
        t => t.includes('unlockWhenServed>')],
    ['packages/web/src/features/authentication/components/sign-in-form.tsx', 'forgot password link shows when mail is configured (flag)',
        '  const { data: edition } = flagsHooks.useFlag(ApFlagId.EDITION);\n',
        '  const { data: edition } = flagsHooks.useFlag(ApFlagId.EDITION);\n  const { data: smtpConfigured } = flagsHooks.useFlag<boolean>(\n    ApFlagId.SMTP_CONFIGURED,\n  );\n',
        t => t.includes('const { data: smtpConfigured }')],
    ['packages/web/src/features/authentication/components/sign-in-form.tsx', 'forgot password link shows when mail is configured',
        '                  {edition !== ApEdition.COMMUNITY &&',
        '                  {(edition !== ApEdition.COMMUNITY ||\n                    smtpConfigured === true) &&',
        t => t.includes('smtpConfigured === true) &&')],
    ['.github/workflows/ci.yml', 'tool-search job runs as CE', '    env:\n      AP_DB_TYPE: POSTGRES\n', '    env:\n      AP_EDITION: ce\n      AP_DB_TYPE: POSTGRES\n', t => t.includes('      AP_EDITION: ce\n      AP_DB_TYPE: POSTGRES\n')],
    ['packages/server/api/src/app/knowledge-base/knowledge-base-chunk.entity.ts', 'declare the hnsw index so the drift check leaves it alone',
        "            columns: ['projectId', 'knowledgeBaseFileId'],\n        },\n    ],",
        "            columns: ['projectId', 'knowledgeBaseFileId'],\n        },\n        {\n            name: 'idx_kb_chunk_embedding',\n            columns: ['embedding'],\n            synchronize: false,\n        },\n    ],",
        t => t.includes("name: 'idx_kb_chunk_embedding'")],
    ['packages/server/api/src/app/app.ts', 'OpenAPI points at this server',
        "                    url: 'https://cloud.activepieces.com/api',\n                    description: 'Production Server',",
        "                    url: '/api',\n                    description: 'This server',",
        t => t.includes("                    url: '/api',\n                    description: 'This server',")],
    ['packages/server/api/src/app/app.ts', 'OpenAPI links the LibrePieces docs',
        "                url: 'https://www.activepieces.com/docs',\n                description: 'Find more info here',",
        "                url: 'https://github.com/librepieces/librepieces',\n                description: 'Find more info here',",
        t => t.includes("url: 'https://github.com/librepieces/librepieces',\n                description: 'Find more info here',")],
    ['packages/server/api/src/app/platform/platform.entity.ts', 'upstream default logos read as LibrePieces logos (import)',
        "} from '../database/database-common'\n",
        "} from '../database/database-common'\nimport { brandLogos } from '../librepieces/facade/helper/brand-logos'\n",
        t => t.includes("import { brandLogos } from '../librepieces/facade/helper/brand-logos'")],
    ['packages/server/api/src/app/platform/platform.entity.ts', 'upstream default logos read as LibrePieces logos (columns)',
        "        logoIconUrl: {\n            type: String,\n            nullable: false,\n        },\n        fullLogoUrl: {\n            type: String,\n            nullable: false,\n        },\n        favIconUrl: {\n            type: String,\n            nullable: false,\n        },",
        "        logoIconUrl: {\n            type: String,\n            nullable: false,\n            transformer: brandLogos.columnTransformer('logoIconUrl'),\n        },\n        fullLogoUrl: {\n            type: String,\n            nullable: false,\n            transformer: brandLogos.columnTransformer('fullLogoUrl'),\n        },\n        favIconUrl: {\n            type: String,\n            nullable: false,\n            transformer: brandLogos.columnTransformer('favIconUrl'),\n        },",
        t => t.includes("transformer: brandLogos.columnTransformer('fullLogoUrl'),")],
    ['packages/core/shared/src/lib/management/invitations/index.ts', 'project invitation needs a valid email',
        "        type: z.literal(InvitationType.PROJECT),\n        email: z.string(),",
        "        type: z.literal(InvitationType.PROJECT),\n        email: z.email(),",
        t => t.includes("        type: z.literal(InvitationType.PROJECT),\n        email: z.email(),")],
    ['packages/core/shared/src/lib/management/invitations/index.ts', 'platform invitation needs a valid email',
        "        type: z.literal(InvitationType.PLATFORM),\n        email: z.string(),",
        "        type: z.literal(InvitationType.PLATFORM),\n        email: z.email(),",
        t => t.includes("        type: z.literal(InvitationType.PLATFORM),\n        email: z.email(),")],
    ['packages/server/api/src/app/user-invitations/user-invitation.service.ts', 'invitation mail failure returns the link',
        "    await emailService(log).sendInvitation({\n        userInvitation,\n        invitationLink,\n    })\n    return userInvitation\n",
        "    const { error } = await tryCatch(() => emailService(log).sendInvitation({\n        userInvitation,\n        invitationLink,\n    }))\n    if (!isNil(error)) {\n        log.warn({ invitationId: userInvitation.id, error: error.message }, 'Invitation email could not be sent, returning the invitation link')\n        return { ...userInvitation, link: invitationLink }\n    }\n    return userInvitation\n",
        t => t.includes("'Invitation email could not be sent, returning the invitation link'")],
    ['packages/server/api/src/app/user-invitations/user-invitation.module.ts', 'invitation accepted event names the accepting user (import)',
        "import { rbacService } from '../librepieces/facade/authentication/project-role/rbac-service'\n",
        "import { rbacService } from '../librepieces/facade/authentication/project-role/rbac-service'\nimport { invitationActor } from '../librepieces/facade/helper/invitation-actor'\n",
        t => t.includes("import { invitationActor } from '../librepieces/facade/helper/invitation-actor'")],
    ['packages/server/api/src/app/user-invitations/user-invitation.module.ts', 'invitation accepted event names the accepting user',
        "invitationEventSource({ request, invitation, userId: null })",
        "invitationEventSource({ request, invitation, userId: await invitationActor.acceptingUserId({ invitation, log: request.log }) })",
        t => t.includes('userId: await invitationActor.acceptingUserId(')],
    ['packages/cli/src/lib/commands/publish-piece.ts', 'CLI json output stays clean',
        "dotenv.config({path: 'packages/server/api/.env'});",
        "dotenv.config({path: 'packages/server/api/.env', quiet: true});",
        t => t.includes("dotenv.config({path: 'packages/server/api/.env', quiet: true});")],
    // Anonymous /templates: the catalog needs a signed-in platform, like template details.
    ['packages/web/src/app/routes/public-routes.tsx', 'anonymous visitors sign in before the template catalog (import)',
        "import { shellHandles } from '@/lib/shell-handle';\n",
        "import { shellHandles } from '@/lib/shell-handle';\nimport { SignedInOnly } from '@/librepieces/signed-in-only';\n",
        t => t.includes("import { SignedInOnly } from '@/librepieces/signed-in-only';\n")],
    ['packages/web/src/app/routes/public-routes.tsx', 'anonymous visitors sign in before the template catalog',
        '        <SuspenseWrapper>\n          <TemplatesPage />\n        </SuspenseWrapper>\n',
        '        <SignedInOnly>\n          <SuspenseWrapper>\n            <TemplatesPage />\n          </SuspenseWrapper>\n        </SignedInOnly>\n',
        t => t.includes('        <SignedInOnly>\n')],
    // AI Center: capabilities and usage are served in every edition.
    ['packages/web/src/app/routes/platform/setup/ai/index.tsx', 'AI Center tabs open in every edition',
        "function AICenter({ section }: { section: AISection }) {\n  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n\n  if (\n    (section === 'capabilities' ||\n      section === 'usage' ||\n      section === 'usage-list' ||\n      section === 'usage-detail') &&\n    edition === ApEdition.COMMUNITY\n  ) {\n    return <Navigate to=\"/platform/ai\" replace />;\n  }\n\n  return (",
        'function AICenter({ section }: { section: AISection }) {\n  return (',
        t => !t.includes('edition === ApEdition.COMMUNITY')],
    ['packages/web/src/app/routes/platform/setup/ai/index.tsx', 'AI Center tabs open in every edition (imports)',
        "import { ApEdition, ApFlagId } from '@activepieces/shared';\nimport { Navigate } from 'react-router-dom';\n\nimport { AdminPage } from '@/app/components/admin';\nimport { flagsHooks } from '@/hooks/flags-hooks';\n",
        "import { AdminPage } from '@/app/components/admin';\n",
        t => !t.includes("import { flagsHooks } from '@/hooks/flags-hooks';")],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'AI Center sub-pages in Community when an agents plugin is installed',
        "          subItems:\n            edition === ApEdition.COMMUNITY\n              ? undefined\n              : [\n                  { to: '/platform/ai', label: t('Providers'), end: true },\n                  { to: '/platform/ai/tiers', label: t('Tiers') },\n                  {\n                    to: '/platform/ai/capabilities',\n                    label: t('Capabilities'),\n                  },\n                  { to: '/platform/ai/usage', label: t('Usage') },\n                ],\n",
        "          subItems:\n            edition === ApEdition.COMMUNITY && !platform.plan.agentsEnabled\n              ? undefined\n              : [\n                  { to: '/platform/ai', label: t('Providers'), end: true },\n                  { to: '/platform/ai/tiers', label: t('Tiers') },\n                  {\n                    to: '/platform/ai/capabilities',\n                    label: t('Capabilities'),\n                  },\n                  { to: '/platform/ai/usage', label: t('Usage') },\n                ],\n",
        t => t.includes("edition === ApEdition.COMMUNITY && !platform.plan.agentsEnabled\n              ? undefined")],
    // Billing: a self-hosted Community install has no subscription to manage.
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'no billing item in the Community edition',
        "        {\n          to: '/platform/billing',\n          label: t('Billing & subscription'),\n          icon: ReceiptIcon,\n          locked: edition === ApEdition.COMMUNITY,\n        },\n",
        "        ...(edition === ApEdition.COMMUNITY\n          ? []\n          : [\n              {\n                to: '/platform/billing',\n                label: t('Billing & subscription'),\n                icon: ReceiptIcon,\n              },\n            ]),\n",
        t => !t.includes("          icon: ReceiptIcon,\n          locked: edition === ApEdition.COMMUNITY,")],
    // Plugin menu items placed in Platform Admin join the group they name.
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'plugin items in the platform menu (import)', "import { platformHooks } from '@/hooks/platform-hooks';\n", "import { platformHooks } from '@/hooks/platform-hooks';\nimport { pluginPlatformNav } from '@/librepieces';\n", t => t.includes("import { pluginPlatformNav } from '@/librepieces';")],
    ['packages/web/src/app/components/sidebar/platform/index.tsx', 'plugin items in the platform menu', '      {groups.map((group) => (\n', '      {pluginPlatformNav.withPluginItems({ groups }).map((group) => (\n', t => t.includes('pluginPlatformNav.withPluginItems({ groups })')],
    ['packages/web/src/app/components/global-search/static-pages.ts', 'billing not searchable in the Community edition',
        "    href: '/platform/billing',\n    icon: ReceiptIcon,\n    requiresPlatformAdmin: true,\n",
        "    href: '/platform/billing',\n    icon: ReceiptIcon,\n    requiresPlatformAdmin: true,\n    hiddenOnEdition: ApEdition.COMMUNITY,\n",
        t => t.includes("    href: '/platform/billing',\n    icon: ReceiptIcon,\n    requiresPlatformAdmin: true,\n    hiddenOnEdition: ApEdition.COMMUNITY,\n")],
    ['packages/web/src/app/routes/platform-routes.tsx', 'billing pages lead to usage in the Community edition (imports)',
        "import React, { Suspense, useMemo } from 'react';\n",
        "import { ApEdition, ApFlagId } from '@activepieces/shared';\nimport React, { Suspense, useMemo } from 'react';\n",
        t => t.includes("import { ApEdition, ApFlagId } from '@activepieces/shared';\nimport React, { Suspense, useMemo } from 'react';\n")],
    ['packages/web/src/app/routes/platform-routes.tsx', 'billing pages lead to usage in the Community edition (flags import)',
        "import { Error, Success } from '@/features/billing';\n",
        "import { Error, Success } from '@/features/billing';\nimport { flagsHooks } from '@/hooks/flags-hooks';\n",
        t => t.includes("import { flagsHooks } from '@/hooks/flags-hooks';")],
    ['packages/web/src/app/routes/platform-routes.tsx', 'billing page leads to usage in the Community edition',
        '            <SettingsBilling />\n',
        '            <UsageInCommunity>\n              <SettingsBilling />\n            </UsageInCommunity>\n',
        t => t.includes('              <SettingsBilling />\n')],
    ['packages/web/src/app/routes/platform-routes.tsx', 'billing success page leads to usage in the Community edition',
        '          <Success />\n',
        '          <UsageInCommunity>\n            <Success />\n          </UsageInCommunity>\n',
        t => t.includes('            <Success />\n')],
    ['packages/web/src/app/routes/platform-routes.tsx', 'billing error page leads to usage in the Community edition',
        '          <Error />\n',
        '          <UsageInCommunity>\n            <Error />\n          </UsageInCommunity>\n',
        t => t.includes('            <Error />\n')],
    ['packages/web/src/app/routes/platform-routes.tsx', 'billing pages lead to usage in the Community edition (guard)',
        'function useAdminPage(): string {\n',
        "function UsageInCommunity({ children }: { children: React.ReactNode }) {\n  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n  if (edition === ApEdition.COMMUNITY) {\n    return <Navigate to=\"/platform/usage\" replace />;\n  }\n  return <>{children}</>;\n}\n\nfunction useAdminPage(): string {\n",
        t => t.includes('function UsageInCommunity(')],
    // Project settings live in a dialog on the project pages, opened with ?settings=<tab>.
    ['packages/web/src/app/routes/project-routes.tsx', 'project settings link opens the settings dialog (import)',
        "import { Navigate, useLocation } from 'react-router-dom';",
        "import { Navigate, useLocation, useParams } from 'react-router-dom';",
        t => t.includes("import { Navigate, useLocation, useParams } from 'react-router-dom';")],
    ['packages/web/src/app/routes/project-routes.tsx', 'project settings link opens the settings dialog',
        "const SettingsRerouter = () => {\n  const { hash } = useLocation();\n  const fragmentWithoutHash = hash.slice(1).toLowerCase();\n  return fragmentWithoutHash ? (\n    <Navigate to={`/settings/${fragmentWithoutHash}`} replace />\n  ) : (\n    <Navigate to=\"/settings/team\" replace />\n  );\n};",
        "const SettingsRerouter = () => {\n  const { hash } = useLocation();\n  const { projectId } = useParams<{ projectId: string }>();\n  const fragmentWithoutHash = hash.slice(1).toLowerCase();\n  const tab =\n    fragmentWithoutHash === 'team'\n      ? 'members'\n      : fragmentWithoutHash || 'general';\n  const automations = `/projects/${projectId}${routesThatRequireProjectId.automations}`;\n  return (\n    <Navigate\n      to={`${automations}?settings=${encodeURIComponent(tab)}`}\n      replace\n    />\n  );\n};",
        t => t.includes('?settings=${encodeURIComponent(tab)}')],
    ['packages/web/src/features/piece-sets/hooks/piece-sets-hooks.ts', 'deleting a piece set drops its detail query instead of refetching it',
        "      mutationFn: ({ id }: PieceSetRef) => pieceSetsApi.delete(id),\n      onSuccess: () => {\n        queryClient.invalidateQueries({ queryKey: pieceSetKeys.all });\n",
        "      mutationFn: ({ id }: PieceSetRef) => pieceSetsApi.delete(id),\n      onSuccess: (_data, { id }) => {\n        queryClient.removeQueries({\n          queryKey: pieceSetKeys.one(id),\n          exact: true,\n        });\n        queryClient.invalidateQueries({\n          queryKey: pieceSetKeys.all,\n          predicate: (query) => query.queryKey[1] !== id,\n        });\n",
        t => t.includes('predicate: (query) => query.queryKey[1] !== id,')],
    ['packages/web/src/app/routes/platform/projects/index.tsx', 'project row checkbox tooltip trigger does not render a nested button',
        "            <TooltipTrigger>\n              <div className={isDisabled ? 'cursor-not-allowed' : ''}>\n",
        "            <TooltipTrigger asChild>\n              <div className={isDisabled ? 'cursor-not-allowed' : ''}>\n",
        t => t.includes("            <TooltipTrigger asChild>\n              <div className={isDisabled ? 'cursor-not-allowed' : ''}>\n")],
    ['packages/server/api/src/app/authentication/authorization.ts', 'project ownership check tolerates a request whose authentication failed',
        "const principalProjectId = request.principal.type === PrincipalType.ENGINE ? request.principal.projectId : (request.projectId ?? undefined)",
        "const principalProjectId = request.principal?.type === PrincipalType.ENGINE ? request.principal.projectId : (request.projectId ?? undefined)",
        t => t.includes('request.principal?.type === PrincipalType.ENGINE')],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row actions follow the write permission (permission import)',
        "import {\n  AgentSummary,\n  FolderDto,\n  PopulatedFlow,\n  Table,\n} from '@activepieces/shared';\n",
        "import { Permission } from '@activepieces/core-utils';\nimport {\n  AgentSummary,\n  FolderDto,\n  PopulatedFlow,\n  Table,\n} from '@activepieces/shared';\n",
        t => t.includes("import { Permission } from '@activepieces/core-utils';")],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row actions follow the write permission (hook import)',
        "import { cn } from '@/lib/utils';\n",
        "import { useAuthorization } from '@/hooks/authorization-hooks';\nimport { cn } from '@/lib/utils';\n",
        t => t.includes("import { useAuthorization } from '@/hooks/authorization-hooks';")],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row actions follow the write permission (check)',
        "  const [isDeleteAgentOpen, setIsDeleteAgentOpen] = useState(false);\n",
        "  const [isDeleteAgentOpen, setIsDeleteAgentOpen] = useState(false);\n  const userCanEditItem = useAuthorization().checkAccess(\n    writePermissionOf(item),\n  );\n",
        t => t.includes('  const userCanEditItem = useAuthorization().checkAccess(')],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row rename needs the write permission',
        "            <DropdownMenuItem onClick={onRename}>\n",
        "            <DropdownMenuItem onClick={onRename} disabled={!userCanEditItem}>\n",
        t => t.includes('<DropdownMenuItem onClick={onRename} disabled={!userCanEditItem}>')],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row duplicate needs the write permission',
        "                onClick={() => onDuplicate(item.data)}\n                disabled={isDuplicating}\n",
        "                onClick={() => onDuplicate(item.data)}\n                disabled={isDuplicating || !userCanEditItem}\n",
        t => t.includes('disabled={isDuplicating || !userCanEditItem}')],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row move needs the write permission',
        "              <DropdownMenuItem\n                onClick={() => {\n                  setMoveFolderId('');\n",
        "              <DropdownMenuItem\n                disabled={!userCanEditItem}\n                onClick={() => {\n                  setMoveFolderId('');\n",
        t => t.includes("                disabled={!userCanEditItem}\n                onClick={() => {\n                  setMoveFolderId('');\n")],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row delete needs the write permission',
        "                <DropdownMenuItem\n                  onSelect={(e) => e.preventDefault()}\n                  className=\"text-danger-11 focus:text-danger-11\"\n                >\n",
        "                <DropdownMenuItem\n                  disabled={!userCanEditItem}\n                  onSelect={(e) => e.preventDefault()}\n                  className=\"text-danger-11 focus:text-danger-11\"\n                >\n",
        t => t.includes("                  disabled={!userCanEditItem}\n                  onSelect={(e) => e.preventDefault()}\n")],
    ['packages/web/src/features/automations/components/automations-table-row.tsx', 'row actions follow the write permission (permission of an item)',
        "): item is Omit<TreeItem, 'data'> & { data: AgentSummary } {\n  return item.type === 'agent';\n}\n",
        "): item is Omit<TreeItem, 'data'> & { data: AgentSummary } {\n  return item.type === 'agent';\n}\n\nfunction writePermissionOf(item: TreeItem): Permission {\n  switch (item.type) {\n    case 'flow':\n      return Permission.WRITE_FLOW;\n    case 'table':\n      return Permission.WRITE_TABLE;\n    case 'agent':\n      return Permission.WRITE_AGENT;\n    default:\n      return Permission.WRITE_FOLDER;\n  }\n}\n",
        t => t.includes('function writePermissionOf(item: TreeItem): Permission {')],
    ['packages/web/src/features/project-releases/hooks/git-sync-hooks.ts', 'git repo query needs the read release permission',
        "  useGitSync: (projectId: string, enabled: boolean) => {\n    const query = useQuery({\n      queryKey: ['git-sync', projectId],\n      queryFn: () => gitSyncApi.get(projectId),\n      staleTime: Infinity,\n      enabled: enabled,\n",
        "  useGitSync: (projectId: string, enabled: boolean) => {\n    const canReadReleases = useAuthorization().checkAccess(\n      Permission.READ_PROJECT_RELEASE,\n    );\n    const query = useQuery({\n      queryKey: ['git-sync', projectId],\n      queryFn: () => gitSyncApi.get(projectId),\n      staleTime: Infinity,\n      enabled: enabled && canReadReleases,\n",
        t => t.includes('enabled: enabled && canReadReleases,')],
    ['packages/server/api/src/app/server.ts', 'requests with control characters in the path get 400 (import)',
        "import { mcpOAuthHttpController, mcpPlatformHttpController } from './mcp/oauth/mcp-oauth.controller'\n",
        "import { malformedRequest } from './librepieces/facade/helper/malformed-request'\nimport { mcpOAuthHttpController, mcpPlatformHttpController } from './mcp/oauth/mcp-oauth.controller'\n",
        t => t.includes("import { malformedRequest } from './librepieces/facade/helper/malformed-request'")],
    ['packages/server/api/src/app/server.ts', 'requests with control characters in the path get 400',
        "    app.setErrorHandler(errorHandler)\n",
        "    app.setErrorHandler(errorHandler)\n    app.addHook('onRequest', malformedRequest.reject)\n",
        t => t.includes("app.addHook('onRequest', malformedRequest.reject)")],
    ['packages/web/src/features/platform-admin/hooks/ai-tool-config-hooks.ts', 'AI capabilities load in CE when a plugin offers agents or chat',
        "    const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n    return useQuery({\n      queryKey: aiToolConfigKeys.all,\n      queryFn: () => aiToolConfigApi.list(),\n      enabled: edition !== ApEdition.COMMUNITY,\n",
        "    const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n    const { platform } = platformHooks.useCurrentPlatform();\n    return useQuery({\n      queryKey: aiToolConfigKeys.all,\n      queryFn: () => aiToolConfigApi.list(),\n      enabled:\n        edition !== undefined &&\n        (edition !== ApEdition.COMMUNITY ||\n          platform.plan.agentsEnabled ||\n          platform.plan.chatEnabled),\n",
        t => t.includes("          platform.plan.chatEnabled),\n")],
    ['packages/web/src/features/platform-admin/hooks/ai-tool-config-hooks.ts', 'AI capabilities load in CE when a plugin offers agents or chat (import)',
        "import { flagsHooks } from '@/hooks/flags-hooks';\n",
        "import { flagsHooks } from '@/hooks/flags-hooks';\nimport { platformHooks } from '@/hooks/platform-hooks';\n",
        t => t.includes("import { platformHooks } from '@/hooks/platform-hooks';")],
    ['packages/web/src/app/routes/platform/setup/pieces/piece-page/index.tsx', 'platform OAuth2 apps open in CE when a plugin serves them (import)',
        "import { platformHooks } from '@/hooks/platform-hooks';\n",
        "import { platformHooks } from '@/hooks/platform-hooks';\nimport { useOAuthAppsServed } from '@/librepieces/oauth-apps-served';\n",
        t => t.includes("import { useOAuthAppsServed } from '@/librepieces/oauth-apps-served';")],
    ['packages/web/src/app/routes/platform/setup/pieces/piece-page/index.tsx', 'platform OAuth2 apps open in CE when a plugin serves them (query)',
        "  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n  const { pieceModel,",
        "  const { data: edition } = flagsHooks.useFlag<ApEdition>(ApFlagId.EDITION);\n  const oauthAppsServed = useOAuthAppsServed();\n  const { pieceModel,",
        t => t.includes('  const oauthAppsServed = useOAuthAppsServed();\n')],
    ['packages/web/src/app/routes/platform/setup/pieces/piece-page/index.tsx', 'platform OAuth2 apps open in CE when a plugin serves them (row)',
        '          configurable={edition !== ApEdition.COMMUNITY}\n',
        '          configurable={edition !== ApEdition.COMMUNITY || oauthAppsServed}\n',
        t => t.includes('configurable={edition !== ApEdition.COMMUNITY || oauthAppsServed}')],
    ['packages/web/src/features/connections/hooks/oauth-apps-hooks.ts', 'platform OAuth2 apps load in CE when a plugin serves them (import)',
        "import { platformHooks } from '@/hooks/platform-hooks';\n",
        "import { platformHooks } from '@/hooks/platform-hooks';\nimport { oauthAppsServed } from '@/librepieces/oauth-apps-served';\n",
        t => t.includes("import { oauthAppsServed } from '@/librepieces/oauth-apps-served';")],
    ['packages/web/src/features/connections/hooks/oauth-apps-hooks.ts', 'platform OAuth2 apps load in CE when a plugin serves them (list)',
        "          edition === ApEdition.COMMUNITY\n            ? {\n                data: [],\n              }\n            : await oauthAppsApi.listPlatformOAuth2Apps({",
        "          edition === ApEdition.COMMUNITY\n            ? await oauthAppsServed.listPlatformApps()\n            : await oauthAppsApi.listPlatformOAuth2Apps({",
        t => t.includes('? await oauthAppsServed.listPlatformApps()')],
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

// Deployment files point at the LibrePieces image, tagged with the version of this tree.
{
    const version = JSON.parse(fs.readFileSync(p('package.json'), 'utf8')).version
    const IMAGE = 'ghcr.io/librepieces/librepieces'
    const rewrites = [
        ['docker-compose.yml', /ghcr\.io\/(?:activepieces\/activepieces|librepieces\/librepieces):[\w.-]+/g, `${IMAGE}:${version}`],
        ['deploy/activepieces-helm/values.yaml', /repository: ghcr\.io\/(?:activepieces\/activepieces|librepieces\/librepieces)\b/g, `repository: ${IMAGE}`],
        ['deploy/activepieces-helm/Chart.yaml', /^appVersion: ".*"$/m, `appVersion: "${version}"`],
    ]
    for (const [rel, pattern, replacement] of rewrites) {
        const label = `${rel}: LibrePieces image ${version}`
        if (!fs.existsSync(p(rel))) {
            results.push(['MISSING', `${label} (file absent)`])
            continue
        }
        const before = fs.readFileSync(p(rel), 'utf8')
        if (!pattern.test(before)) {
            results.push(['MISSING', label])
            continue
        }
        const after = before.replace(pattern, replacement)
        if (after === before) {
            results.push(['ok', label])
            continue
        }
        fs.writeFileSync(p(rel), after)
        results.push(['changed', label])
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

{
    const rebrand = spawnSync(process.execPath, [fileURLToPath(new URL('./rebrand.mjs', import.meta.url)), root], { encoding: 'utf8' })
    process.stdout.write(rebrand.stdout)
    results.push([rebrand.status === 0 ? 'ok' : 'MISSING', `rebrand.mjs${rebrand.status === 0 ? '' : `\n${rebrand.stderr}`}`])
}

for (const [status, msg] of results) console.log(`${status.padEnd(8)} ${msg}`)
const missing = results.filter(r => r[0] === 'MISSING').length
if (missing > 0) {
    console.error(`\n${missing} step(s) could not be applied: upstream changed. Update tools/librepieces/strip-ee.mjs.`)
    process.exit(1)
}
