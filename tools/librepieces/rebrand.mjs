#!/usr/bin/env node
// Replaces the user-visible "Activepieces" product name with "LibrePieces" in the
// web app, its translations and the texts the API shows to people, and hides UI
// that does nothing in this fork. Idempotent: safe to run on a tree already rebranded.
//
// Usage: node tools/librepieces/rebrand.mjs [repoRoot]
//
// Never touched: translation keys, code identifiers, package names, URLs to
// upstream docs/registry/CDN, copyright and attribution. Strings that name
// Activepieces' own services (the managed "Activepieces AI" provider, its credits,
// cloud billing and sales, the upstream translation project) are kept on purpose.
//
// Each step reports "changed" or "ok". A step whose anchor is not found and was
// not already applied reports "MISSING"; the script then exits 1.

import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] ?? '.')
const p = (...a) => path.join(root, ...a)
const results = []

const BRAND = 'LibrePieces'
const BRAND_RE = /(?<![\w@./-])Activepieces(?![\w-]|\.(?:com|ai|io|cloud)\b)/g

// Translation values. Keys are English source strings; a key listed here keeps its
// value in every locale because it names an Activepieces service, not this product.
const LOCALES_DIR = 'packages/web/public/locales'
const KEEP_KEYS = new Set([
    'Help translate Activepieces →',
    'For questions about billing contact us at support@activepieces.com',
    'Available on self-hosted Activepieces. Talk to sales to set it up.',
    'Activepieces AI is on for your trial',
    "Plans that include Embedding don't usually come with the Activepieces AI provider. You can use both together only during the trial.",
    'Includes {credits} Activepieces credits',
    'Activepieces credits',
    'Activepieces',
    'What these calls used of your Activepieces credits',
    'Activepieces credits are always exact.',
    'Model by Activepieces',
    'Activepieces AI — non 3rd-party ai i.e OpenAI',
    'Activepieces AI',
    'Credits are the unit used to measure your usage on Activepieces. Every action you run consumes a certain number of credits depending on what it does.',
    "Here's what each action in Activepieces costs:",
    'BYOK stands for Bring Your Own Key. You connect your own AI provider API key, and Activepieces charges only 1 credit per call instead of the full model cost.',
])
// Machine translations that mangled the product name: [locale, key, find, replace].
const LOCALE_FIXES = [
    ['zh', 'wants to connect to your Activepieces account', 'Actives ', `${BRAND} `],
    ['zh', 'Internal errors are failures inside Activepieces itself (engine or worker), not in your flow logic. Grouped by the project and flow they affected.', 'Activeches', BRAND],
]
// Values replaced whole, per locale (en is the fallback for a locale not listed).
const VALUE_OVERRIDES = {
    'Switch your Activepieces to the Enterprise edition to use them.': {
        en: 'Install the LibrePieces workers plugin to use them.',
        de: 'Installieren Sie das LibrePieces-Workers-Plugin, um sie zu verwenden.',
        es: 'Instala el plugin de workers de LibrePieces para usarlos.',
        fr: 'Installez le plugin workers de LibrePieces pour les utiliser.',
        ja: '使用するには LibrePieces の workers プラグインをインストールしてください。',
        nl: 'Installeer de LibrePieces workers-plugin om ze te gebruiken.',
        pt: 'Instale o plugin de workers do LibrePieces para usá-los.',
        zh: '安装 LibrePieces workers 插件以使用它们。',
        'zh-TW': '安裝 LibrePieces workers 外掛以使用它們。',
    },
}
const ENTRY_RE = /^(\s*)("(?:[^"\\]|\\.)*")(\s*:\s*)("(?:[^"\\]|\\.)*")(,?)$/gm

if (!fs.existsSync(p(LOCALES_DIR))) {
    results.push(['MISSING', `${LOCALES_DIR} not found`])
}
else {
    for (const locale of fs.readdirSync(p(LOCALES_DIR)).sort()) {
        const rel = `${LOCALES_DIR}/${locale}/translation.json`
        if (!fs.existsSync(p(rel))) continue
        const before = fs.readFileSync(p(rel), 'utf8')
        const fixes = LOCALE_FIXES.filter(([l]) => l === locale)
        let count = 0
        const fixed = new Set()
        const after = before.replace(ENTRY_RE, (line, indent, keyToken, sep, valueToken, comma) => {
            const key = JSON.parse(keyToken)
            let value = valueToken
            if (!KEEP_KEYS.has(key)) value = value.replace(BRAND_RE, () => { count++; return BRAND })
            const override = VALUE_OVERRIDES[key]
            if (override !== undefined) {
                const wanted = JSON.stringify(override[locale] ?? override.en)
                if (value !== wanted) {
                    value = wanted
                    count++
                }
            }
            for (const [, fixKey, find, replace] of fixes) {
                if (fixKey !== key) continue
                if (value.includes(find)) {
                    value = value.replace(find, replace)
                    count++
                }
                if (value.includes(BRAND)) fixed.add(fixKey)
            }
            return `${indent}${keyToken}${sep}${value}${comma}`
        })
        JSON.parse(after)
        for (const [, fixKey] of fixes) {
            if (!fixed.has(fixKey)) results.push(['MISSING', `${rel}: fix for "${fixKey.slice(0, 40)}…"`])
        }
        if (after !== before) fs.writeFileSync(p(rel), after)
        results.push([count > 0 ? 'changed' : 'ok', `${rel} (${count} replaced)`])
    }
}

// Source edits: [file, description, find, replace]. Every occurrence of find is replaced;
// the step counts as applied when find is gone and replace is present.
const EDITS = [
    ['packages/web/src/app/routes/chat/flow-chat.tsx', 'chat bot fallback name', "chatUI?.platformName ?? 'Activepieces'}", `chatUI?.platformName ?? '${BRAND}'}`],
    ['packages/web/src/app/routes/platform/infra/event-destinations/lib/handler-flow-builder.ts', 'event handler template author', "author: 'Activepieces',", `author: '${BRAND}',`],
    ['packages/web/src/app/routes/platform/plan-feature-sample.tsx', 'API keys teaser', 'access Activepieces APIs.', `access ${BRAND} APIs.`],
    ['packages/web/src/features/project-releases/components/connect-git-dialog.tsx', 'git remote placeholder', 'placeholder="git@github.com:activepieces/activepieces.git"', 'placeholder="git@github.com:librepieces/librepieces.git"'],
    ['packages/web/src/features/project-releases/components/connect-git-dialog.tsx', 'git branch placeholder', '<Input placeholder="activepieces" {...field} />', '<Input placeholder="librepieces" {...field} />'],
    ['packages/web/src/components/custom/show-powered-by.tsx', '"Built with" mark import', "import { cn } from '@/lib/utils';\n", "import { cn } from '@/lib/utils';\nimport { LibrePiecesMark } from '@/librepieces/brand';\n"],
    ['packages/web/src/components/custom/show-powered-by.tsx', '"Built with" name', '<div className="font-semibold">activepieces</div>', `<div className="font-semibold">${BRAND}</div>`],
    ['packages/server/api/src/app/app.ts', 'OpenAPI title', "title: 'Activepieces Documentation',", `title: '${BRAND} Documentation',`],
    ['packages/server/api/src/app/app.ts', 'startup edition log', "}, 'Activepieces Edition')", `}, '${BRAND} Edition')`],
    ['packages/server/api/src/app/app-connection/app-connection-service/oauth2/oauth2-discovery.ts', 'OAuth2 dynamic client name', "client_name: 'Activepieces',", `client_name: '${BRAND}',`],
    ['packages/server/api/src/app/mcp/mcp-server-builder.ts', 'MCP server name', "name: 'Activepieces',\n        title: 'Activepieces',", `name: '${BRAND}',\n        title: '${BRAND}',`],
    ['packages/server/api/src/app/mcp/mcp-server-builder.ts', 'MCP server website', "websiteUrl: 'https://activepieces.com',", "websiteUrl: 'https://github.com/librepieces/librepieces',"],
    ['packages/server/api/src/app/mcp/mcp-server-builder.ts', 'MCP server description', "description: 'Automation and workflow MCP server by Activepieces',", `description: 'Automation and workflow MCP server by ${BRAND}',`],
    ['packages/server/api/src/app/mcp/mcp-server-builder.ts', 'MCP server svg icon', "src: 'https://cdn.activepieces.com/brand/logo.svg',", "src: 'https://raw.githubusercontent.com/librepieces/librepieces/main/packages/web/public/logo.svg',"],
    ['packages/server/api/src/app/mcp/mcp-server-builder.ts', 'MCP server png icon', "src: 'https://cdn.activepieces.com/brand/logo-192.png',", "src: 'https://raw.githubusercontent.com/librepieces/librepieces/main/packages/web/public/logo-192.png',"],
    ['packages/server/api/src/app/mcp/tools/ap-create-flow.ts', 'MCP tool description', "'Create a new flow in Activepieces'", `'Create a new flow in ${BRAND}'`],
    ['packages/server/api/src/app/mcp/tools/ap-setup-guide.ts', 'MCP setup guide steps', 'Open your Activepieces dashboard', `Open your ${BRAND} dashboard`],
    ['packages/server/api/src/app/mcp/tools/ap-update-trigger.ts', 'MCP trigger hint', 'configure the trigger in the Activepieces UI.', `configure the trigger in the ${BRAND} UI.`],
    ['packages/server/api/src/app/mcp/tools/ap-validate-step-config.ts', 'MCP step hint', 'require configuration in the Activepieces UI:', `require configuration in the ${BRAND} UI:`],
    ['packages/server/api/src/app/pieces/piece-install-service.ts', 'piece version error', 'does not support Activepieces ${currentRelease}', `does not support ${BRAND} \${currentRelease}`],
    ['packages/server/api/src/app/knowledge-base/knowledge-base.module.ts', 'pgvector error', 'in the Activepieces database, then restart.', `in the ${BRAND} database, then restart.`],
    ['packages/web/src/app/components/help-and-feedback.tsx', 'release notes link', 'to="https://github.com/activepieces/activepieces/releases"', 'to="https://github.com/librepieces/librepieces/releases"'],
    ['packages/web/src/app/routes/platform/infra/health/components/system-health-tab.tsx', 'version row releases link', "link: 'https://github.com/activepieces/activepieces/releases',", "link: 'https://github.com/librepieces/librepieces/releases',"],
    ['packages/server/api/src/app/ai/providers/litellm-discovery.ts', 'LiteLLM SSRF block message', 'Activepieces blocked the request to ${config.baseUrl}', 'The server blocked the request to ${config.baseUrl}'],
    ['packages/server/utils/src/ai-tool-services.ts', 'AI tool HTTP User-Agent', "'User-Agent': 'Mozilla/5.0 (compatible; Activepieces/1.0)',", `'User-Agent': 'Mozilla/5.0 (compatible; ${BRAND}/1.0)',`],
    ['packages/server/utils/src/ai-tool-services.ts', 'SearXNG connection test query', "await searchSearxng({ tool, query: 'activepieces', maxResults: 1, timeoutMs: TEST_TIMEOUT_MS })", "await searchSearxng({ tool, query: 'test', maxResults: 1, timeoutMs: TEST_TIMEOUT_MS })"],
    ['packages/server/utils/test/ai-tool-services.test.ts', 'SearXNG connection test query expectation', "params: { q: 'activepieces', format: 'json' }", "params: { q: 'test', format: 'json' }"],
    ['packages/server/utils/src/ap-version.ts', 'latest version comes from the fork', "'https://raw.githubusercontent.com/activepieces/activepieces/main/package.json',", "'https://raw.githubusercontent.com/librepieces/librepieces/main/package.json',"],
    // Telemetry: the "Deployment setup" snapshot went with the Enterprise code, so its switch does nothing here.
    ['packages/web/src/app/routes/platform/infra/configurations/telemetry-section.tsx', 'drop unused Server icon', "import { Activity, Server } from 'lucide-react';", "import { Activity } from 'lucide-react';"],
    ['packages/web/src/app/routes/platform/infra/configurations/index.tsx', 'telemetry skeleton has one row', '{[0, 1].map((row) => (', '{[0].map((row) => ('],
]

// Regex edits for blocks: [file, description, pattern, replacement, applied(text)].
const BANNER_GLYPHS = {
    L: [' _      ', '| |     ', '| |     ', '| |     ', '| |____ ', '|______|'],
    I: [' _____ ', '|_   _|', '  | |  ', '  | |  ', ' _| |_ ', '|_____|'],
    B: [' ____  ', '|  _ \\ ', '| |_) |', '|  _ < ', '| |_) |', '|____/ '],
    R: [' _____  ', '|  __ \\ ', '| |__) |', '|  _  / ', '| | \\ \\ ', '|_|  \\_\\'],
    E: [' ______ ', '|  ____|', '| |__   ', '|  __|  ', '| |____ ', '|______|'],
    P: [' _____  ', '|  __ \\ ', '| |__) |', '|  ___/ ', '| |     ', '|_|     '],
    C: ['  _____ ', ' / ____|', '| |     ', '| |     ', '| |____ ', ' \\_____|'],
    S: ['  _____ ', ' / ____|', '| (___  ', ' \\___ \\ ', ' ____) |', '|_____/ '],
}
const BANNER = [0, 1, 2, 3, 4, 5]
    .map((row) => [...'LIBREPIECES'].map((c) => BANNER_GLYPHS[c][row]).join(' ').trimEnd())
    .join('\n')
    .replaceAll('\\', '\\\\')
const POWERED_BY_MARK = '<LibrePiecesMark className="size-[15px] opacity-70" />'

const REGEX_EDITS = [
    ['packages/server/api/src/app/app.ts', 'startup banner',
        /(app\.log\.info\(`\n)[\s\S]*?(\n\nThe application started on )/,
        `$1${BANNER}$2`,
        (t) => t.includes(`app.log.info(\`\n${BANNER}\n\nThe application started on `)],
    ['packages/web/src/components/custom/show-powered-by.tsx', '"Built with" mark',
        /<svg\n\s*width=\{15\}[\s\S]*?M6\.46013[\s\S]*?<\/svg>/,
        POWERED_BY_MARK,
        (t) => t.includes(POWERED_BY_MARK) && !t.includes('M6.46013')],
    ['packages/web/src/app/routes/platform/infra/configurations/telemetry-section.tsx', 'hide inert "Deployment setup" row',
        /\n {6}<SettingsRow\n {8}icon=\{<Server \/>\}[\s\S]*?\n {6}<\/SettingsRow>(?=\n)/,
        '',
        (t) => !t.includes('isInfraSetupTelemetryEnabled')],
]

for (const [rel, desc, find, replace] of EDITS) {
    const label = `${rel}: ${desc}`
    if (!fs.existsSync(p(rel))) {
        results.push(['MISSING', `${label} (file absent)`])
        continue
    }
    const before = fs.readFileSync(p(rel), 'utf8')
    const count = before.split(find).length - 1
    if (count === 0 || (replace.includes(find) && before.includes(replace))) {
        results.push([before.includes(replace) ? 'ok' : 'MISSING', label])
        continue
    }
    fs.writeFileSync(p(rel), before.replaceAll(find, replace))
    results.push(['changed', `${label} (${count} replaced)`])
}

for (const [rel, desc, pattern, replacement, applied] of REGEX_EDITS) {
    const label = `${rel}: ${desc}`
    if (!fs.existsSync(p(rel))) {
        results.push(['MISSING', `${label} (file absent)`])
        continue
    }
    const before = fs.readFileSync(p(rel), 'utf8')
    if (applied(before)) {
        results.push(['ok', label])
        continue
    }
    const after = before.replace(pattern, replacement)
    if (after === before) {
        results.push(['MISSING', label])
        continue
    }
    fs.writeFileSync(p(rel), after)
    results.push(applied(after) ? ['changed', label] : ['MISSING', `${label} (partially applied)`])
}

for (const [status, msg] of results) console.log(`${status.padEnd(8)} ${msg}`)
const missing = results.filter((r) => r[0] === 'MISSING').length
if (missing > 0) {
    console.error(`\n${missing} step(s) could not be applied: upstream changed. Update tools/librepieces/rebrand.mjs.`)
    process.exit(1)
}
