#!/usr/bin/env node
// Points every import of the removed packages/server/api/src/app/ee/** at the
// LibrePieces facade (packages/server/api/src/app/librepieces/facade/**), keeping the same
// sub-path. Recomputes each relative path, so it works from any depth.
// Idempotent: a tree already rewritten has nothing left to change.
//
// Usage: node tools/librepieces/rewrite-imports.mjs [repoRoot] [--check]
//   --check  only report; exit 1 if something would change.
//
// After rewriting, files importing the facade get their import order fixed
// (only the import-x/order rule), since 'librepieces/' sorts differently from 'ee/'.

import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const args = process.argv.slice(2)
const check = args.includes('--check')
const root = path.resolve(args.find((a) => !a.startsWith('--')) ?? '.')
const apiRoot = path.join(root, 'packages/server/api')
const eeDir = path.join(apiRoot, 'src/app/ee')
const facadeDir = path.join(apiRoot, 'src/app/librepieces/facade')
const MAX_ORDER_ROUNDS = 20
const SCAN_DIRS = ['src', 'test'].map((d) => path.join(apiRoot, d))

const SPEC_RE = /((?:import|export)\s+(?:type\s+)?[^'";]*?\s+from\s+|import\(\s*|vi\.mock\(\s*|jest\.mock\(\s*)(['"])(\.{1,2}\/[^'"]*)\2/g

function* walk(dir) {
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) {
            if (p === facadeDir || e.name === 'node_modules') continue
            yield* walk(p)
        }
        else if (/\.(ts|tsx|mts)$/.test(e.name)) yield p
    }
}

function toPosix(p) {
    return p.split(path.sep).join('/')
}

let filesChanged = 0
let importsChanged = 0
for (const file of SCAN_DIRS.flatMap((d) => [...walk(d)])) {
    if (file.startsWith(eeDir + path.sep)) continue
    const src = fs.readFileSync(file, 'utf8')
    let count = 0
    const out = src.replace(SPEC_RE, (match, prefix, quote, spec) => {
        const target = path.resolve(path.dirname(file), spec)
        if (target !== eeDir && !target.startsWith(eeDir + path.sep)) return match
        const newTarget = path.join(facadeDir, path.relative(eeDir, target))
        let rel = toPosix(path.relative(path.dirname(file), newTarget))
        if (!rel.startsWith('.')) rel = './' + rel
        count++
        return `${prefix}${quote}${rel}${quote}`
    })
    if (count === 0) continue
    filesChanged++
    importsChanged += count
    if (!check) fs.writeFileSync(file, out)
    console.log(`${check ? 'would rewrite' : 'rewrote'} ${count} import(s) in ${toPosix(path.relative(root, file))}`)
}

console.log(`\n${importsChanged} import(s) in ${filesChanged} file(s)${check ? ' need rewriting' : ' rewritten'}`)
if (check && importsChanged > 0) process.exit(1)
if (!check) await fixImportOrder()

async function fixImportOrder() {
    const users = SCAN_DIRS.flatMap((d) => [...walk(d)])
        .filter((f) => !f.startsWith(eeDir + path.sep) && fs.readFileSync(f, 'utf8').includes('librepieces/facade/'))
    if (users.length === 0) return
    const require = createRequire(path.join(apiRoot, 'package.json'))
    const { ESLint } = require('eslint')
    const eslint = new ESLint({
        cwd: apiRoot,
        useEslintrc: false,
        fix: true,
        overrideConfig: {
            parser: require.resolve('@typescript-eslint/parser'),
            parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
            plugins: ['import-x'],
            settings: apiConfig().settings ?? {},
            rules: { 'import-x/order': importOrderRuleFromApiConfig() },
        },
        resolvePluginsRelativeTo: apiRoot,
    })
    const fixed = new Set()
    let pending = users
    for (let round = 0; round < MAX_ORDER_ROUNDS && pending.length > 0; round++) {
        const results = await eslint.lintFiles(pending)
        await ESLint.outputFixes(results)
        pending = results.filter((r) => r.output !== undefined).map((r) => r.filePath)
        pending.forEach((f) => fixed.add(f))
    }
    if (pending.length > 0) throw new Error(`import order did not settle in: ${pending.join(', ')}`)
    console.log(`import order fixed in ${fixed.size} of ${users.length} file(s) importing the facade`)
}

function importOrderRuleFromApiConfig() {
    const config = apiConfig()
    const rule = (config.overrides ?? []).map((o) => o.rules?.['import-x/order']).find((r) => r !== undefined)
    if (rule === undefined) throw new Error('import-x/order not found in packages/server/api/.eslintrc.json')
    return rule
}

function apiConfig() {
    return JSON.parse(fs.readFileSync(path.join(apiRoot, '.eslintrc.json'), 'utf8'))
}
