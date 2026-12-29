// Lists every import (relative, or 'ee-embed-sdk' without the LibrePieces package) that no longer resolves after removing EE.
// Usage: node scan-broken.mjs <repoRoot>  -> prints JSON
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2])
const embedSdkExists = fs.existsSync(path.join(root, 'packages/librepieces/embed-sdk/package.json'))
const exts = ['.ts', '.tsx', '.mts', '.js', '.mjs']
const IMPORT_RE = /(?:import|export)\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

function* walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
        const p = path.join(dir, e.name)
        if (e.isDirectory()) yield* walk(p)
        else if (/\.(ts|tsx|mts)$/.test(e.name) && !e.name.endsWith('.d.ts')) yield p
    }
}

function resolves(from, spec) {
    const base = path.resolve(path.dirname(from), spec)
    const cands = [base, ...exts.map(x => base + x), ...exts.map(x => path.join(base, 'index' + x))]
    if (spec.endsWith('.js')) cands.push(base.replace(/\.js$/, '.ts'))
    return cands.some(c => fs.existsSync(c) && fs.statSync(c).isFile())
}

const out = []
for (const pkgDir of ['packages']) {
    for (const file of walk(path.join(root, pkgDir))) {
        const src = fs.readFileSync(file, 'utf8')
        for (const m of src.matchAll(IMPORT_RE)) {
            const spec = m[3] ?? m[4]
            const broken = (spec === 'ee-embed-sdk' && !embedSdkExists) || (spec.startsWith('.') && !resolves(file, spec))
            if (!broken) continue
            const line = src.slice(0, m.index).split('\n').length
            const names = (m[2] ?? '').replace(/[{}\n]/g, ' ').split(',').map(s => s.trim().replace(/^type\s+/, '')).filter(Boolean)
            out.push({ file: path.relative(root, file).replaceAll('\\', '/'), line, spec, typeOnly: !!m[1], names })
        }
    }
}
console.log(JSON.stringify(out, null, 1))
