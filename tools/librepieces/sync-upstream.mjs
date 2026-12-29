#!/usr/bin/env node
// Rebuilds the base from an upstream snapshot: base = transform(upstream tree) + our owned paths.
//
// Usage: node tools/librepieces/sync-upstream.mjs --upstream <git dir> --ref <ref> [--target <dir>]
//            [--upstream-url <url>] [--regen-entities] [--skip-install] [--install-ignore-scripts]
//            [--history <git dir>] [--report-dir <dir>] [--accept-license]
//
// License watch (see license-guard.mjs): a changed root LICENSE stops the sync with exit code 3 until it is
// reviewed and accepted with --accept-license. Other license findings between the previous snapshot (the
// commit in UPSTREAM) and the new one, and the upstream changelog (from --history, default --upstream),
// go to <report-dir>/sync-report.{json,md}.
//
// --install-ignore-scripts is for local Windows runs, where a dependency postinstall fails; entity
// regeneration then needs the sqlite3 native binding in place.
//        node tools/librepieces/sync-upstream.mjs --record-entities [--target <dir>]
//
// Upstream files are written with a throwaway index of the upstream repository, so no upstream
// git object (and none of its Enterprise history) ever enters the target repository.
// The target must be a clean git work tree. Nothing is committed: the caller reviews and commits.

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { licenseGuard } from './license-guard.mjs'

const args = parseArgs(process.argv.slice(2))
const target = path.resolve(args.target ?? '.')
const toolsDir = path.join(target, 'tools/librepieces')
const config = JSON.parse(fs.readFileSync(path.join(toolsDir, 'owned-paths.json'), 'utf8'))
const ENTITIES_LOCK = path.join(toolsDir, 'entities.lock.json')
const LICENSE_LOCK = path.join(toolsDir, 'license.lock.json')
const EXIT_LICENSE_CHANGED = 3
const MAX_CHANGELOG_LINES = 400
const ENTITY_INPUTS = [
    'packages/server/api/src/app/database/migration',
    'packages/server/api/src/app/database/postgres-connection.ts',
    'packages/server/api/librepieces-tools/schema-tool.ts',
    'tools/librepieces/generate-entities.mjs',
    'tools/librepieces/entity-tables.json',
    'tools/librepieces/entity-types.json',
]

if (args['record-entities']) {
    writeEntitiesLock()
    console.log(`recorded ${rel(ENTITIES_LOCK)}`)
    process.exit(0)
}

main()

function main() {
    if (!args.upstream || !args.ref) fail('--upstream and --ref are required')
    const upstream = path.resolve(args.upstream)
    if (git({ cwd: target, args: ['status', '--porcelain'] }).trim() !== '') fail(`target ${target} has uncommitted changes`)

    const commit = git({ cwd: upstream, args: ['rev-parse', `${args.ref}^{commit}`] }).trim()
    step(`upstream ${args.ref} = ${commit}`)
    const previous = previousUpstreamCommit()
    const license = watchLicense({ upstream, commit, previous })

    const upstreamFiles = git({ cwd: upstream, args: ['ls-tree', '-r', '--name-only', '-z', commit] }).split('\0').filter(Boolean)
    const clashes = upstreamFiles.filter((f) => isOwned(f))
    if (clashes.length > 0) fail(`upstream now ships files under our owned paths:\n  ${clashes.join('\n  ')}`)

    removeNonOwnedFiles()
    materialize({ upstream, commit })
    step(`materialized ${upstreamFiles.length} upstream files`)

    run({ label: 'strip-ee', cmd: process.execPath, cmdArgs: [path.join(toolsDir, 'strip-ee.mjs'), target] })
    if (!args['skip-install']) {
        const installArgs = args['install-ignore-scripts'] ? ['install', '--ignore-scripts'] : ['install']
        run({ label: 'bun install', cmd: 'bun', cmdArgs: installArgs, cwd: target })
    }
    run({ label: 'rewrite-imports', cmd: process.execPath, cmdArgs: [path.join(toolsDir, 'rewrite-imports.mjs'), target] })
    syncEntities()

    fs.writeFileSync(path.join(target, 'UPSTREAM'), upstreamRecord({ commit }))
    verify()
    const changed = git({ cwd: target, args: ['status', '--porcelain'] }).split('\n').filter(Boolean).length
    step(`done: ${changed} path(s) changed against the current base`)
    writeReport({ commit, previous, license, changed })
}

function previousUpstreamCommit() {
    const file = path.join(target, 'UPSTREAM')
    if (!fs.existsSync(file)) return null
    const match = fs.readFileSync(file, 'utf8').match(/^commit=([0-9a-f]{40})$/m)
    return match ? match[1] : null
}

function watchLicense({ upstream, commit, previous }) {
    const check = licenseGuard.checkLicense({ upstream, commit, lockFile: LICENSE_LOCK })
    if (!check.ok && !args['accept-license']) {
        const how = previous ? `git diff ${previous} ${commit} -- LICENSE` : `git show ${commit}:LICENSE`
        fail(`LICENSE changed upstream (recorded ${check.recorded ?? 'none'}, now ${check.current}). It defines what is Enterprise: review it (${how}), update strip-ee if needed, then rerun with --accept-license.`, EXIT_LICENSE_CHANGED)
    }
    if (!check.ok) {
        licenseGuard.recordLicense({ upstream, commit, lockFile: LICENSE_LOCK })
        step('license: LICENSE change accepted and recorded')
    }
    else {
        step('license: LICENSE unchanged')
    }
    if (!previous || !licenseGuard.hasCommit({ upstream, ref: previous })) {
        step('license: previous snapshot not available, change scan skipped')
        return { accepted: !check.ok, findings: null, changelog: null, dropped: null }
    }
    const findings = licenseGuard.scanChanges({ upstream, from: previous, to: commit, forbidden: config.forbidden })
    const history = path.resolve(args.history ?? args.upstream)
    const changelog = licenseGuard.changelog({ history, from: previous, to: commit })
    const dropped = licenseGuard.changelog({ history, from: commit, to: previous })
    step(`license: ${findings.length} finding(s) to review; changelog: ${changelog ? `${changelog.length} upstream commit(s) added, ${dropped?.length ?? "?"} in the base but not in ${args.ref}` : 'history not available'}`)
    return { accepted: !check.ok, findings, changelog, dropped }
}

function writeReport({ commit, previous, license, changed }) {
    if (!args['report-dir']) return
    const dir = path.resolve(args['report-dir'])
    fs.mkdirSync(dir, { recursive: true })
    const review = license.accepted || (license.findings?.length ?? 0) > 0
    const json = { ref: args.ref, commit, previous, changedPaths: changed, licenseReview: review, licenseAccepted: license.accepted, findings: license.findings, changelogCount: license.changelog?.length ?? null, droppedCount: license.dropped?.length ?? null }
    fs.writeFileSync(path.join(dir, 'sync-report.json'), JSON.stringify(json, null, 2) + '\n')
    fs.writeFileSync(path.join(dir, 'sync-report.md'), reportMarkdown({ commit, previous, license, changed }))
    fs.writeFileSync(path.join(dir, 'upstream-commits.md'), commitsMarkdown({ changelog: license.changelog }))
    fs.writeFileSync(path.join(dir, 'commit-message.txt'), commitMessage({ commit, previous, license }))
}

function commitMessage({ commit, previous, license }) {
    const head = [
        `Upstream ${previous ? previous.slice(0, 7) : '(none)'} -> ${args.ref} (${commit.slice(0, 12)}).`,
        `${license.changelog?.length ?? 'Unknown number of'} upstream commit(s), consolidated by tools/librepieces/sync-upstream.mjs.`,
    ]
    if (!license.changelog || license.changelog.length === 0) return head.join('\n') + '\n'
    const entries = license.changelog.map((c) => {
        const body = c.body ? '\n\n' + c.body.split('\n').map((l) => (l ? `    ${l}` : '')).join('\n') : ''
        return `* ${c.sha.slice(0, 12)} ${c.date} ${c.author}\n  ${c.subject}${body}`
    })
    return [...head, '', 'Upstream commits, newest first:', '', entries.join('\n\n')].join('\n') + '\n'
}

function commitsMarkdown({ changelog }) {
    if (!changelog || changelog.length === 0) return ''
    const web = (args['upstream-url'] ?? '').replace(/\.git$/, '')
    const link = (sha) => (web ? `[\`${sha.slice(0, 7)}\`](${web}/commit/${sha})` : `\`${sha.slice(0, 7)}\``)
    const fence = (text) => '~~~text\n' + text.replace(/~~~/g, '~ ~ ~') + '\n~~~'
    const entries = changelog.map((c) => [`#### ${c.subject}`, `${c.date} · ${c.author} · ${link(c.sha)}`, ...(c.body ? ['', fence(c.body)] : [])].join('\n'))
    return entries.join('\n\n') + '\n'
}

function reportMarkdown({ commit, previous, license, changed }) {
    const web = (args['upstream-url'] ?? '').replace(/\.git$/, '')
    const link = (sha) => (web ? `[\`${sha.slice(0, 7)}\`](${web}/commit/${sha})` : `\`${sha.slice(0, 7)}\``)
    const lines = [
        '### Upstream',
        `${previous ? link(previous) : '(no previous snapshot)'} → \`${args.ref}\` ${link(commit)}, ${changed} path(s) changed in the base.`,
        '',
        '### License check',
        license.accepted ? '- **LICENSE changed upstream and was accepted in this run.** Review it before merging.' : '- LICENSE unchanged (matches `tools/librepieces/license.lock.json`).',
    ]
    if (license.findings === null) lines.push('- Change scan skipped: previous snapshot not available.')
    else if (license.findings.length === 0) lines.push('- No license files, license fields, new `ee` directories or license wording added.')
    else {
        lines.push(`- **${license.findings.length} finding(s) to review before merging:**`, '', '| Kind | Path | Detail |', '|---|---|---|')
        for (const f of license.findings) lines.push(`| ${f.kind} | \`${f.path}\` | ${f.detail.replace(/\|/g, '\\|')} |`)
    }
    lines.push('', '### Upstream changes')
    if (!license.changelog) lines.push('History not available.')
    else {
        lines.push(`${license.changelog.length} commit(s), newest first.`, '')
        for (const c of license.changelog.slice(0, MAX_CHANGELOG_LINES)) lines.push(`- ${c.date} ${c.subject} (${link(c.sha)})`)
        if (license.changelog.length > MAX_CHANGELOG_LINES) lines.push(`- … ${license.changelog.length - MAX_CHANGELOG_LINES} more`)
    }
    if (license.dropped && license.dropped.length > 0) {
        lines.push('', '### Upstream commits this version does not have', `${license.dropped.length} commit(s) in the current base are not in \`${args.ref}\`, newest first. Between releases this is the previous release's own version-pin commit; many more means \`${args.ref}\` is older than the base.`, '')
        for (const c of license.dropped.slice(0, MAX_CHANGELOG_LINES)) lines.push(`- ${c.date} ${c.subject} (${link(c.sha)})`)
        if (license.dropped.length > MAX_CHANGELOG_LINES) lines.push(`- … ${license.dropped.length - MAX_CHANGELOG_LINES} more`)
    }
    return lines.join('\n') + '\n'
}

function removeNonOwnedFiles() {
    const tracked = git({ cwd: target, args: ['ls-files', '-z'] }).split('\0').filter(Boolean)
    const removed = tracked.filter((f) => !isOwned(f))
    for (const f of removed) fs.rmSync(path.join(target, f), { force: true })
    removeEmptyDirs(target)
    step(`removed ${removed.length} non-owned tracked files`)
}

function materialize({ upstream, commit }) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'librepieces-sync-'))
    const env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, 'index') }
    try {
        git({ cwd: upstream, args: ['read-tree', commit], env })
        git({
            cwd: upstream,
            args: ['-c', 'core.autocrlf=false', '-c', 'core.symlinks=false', `--work-tree=${target}`, 'checkout-index', '--all', '--force'],
            env,
        })
    }
    finally {
        fs.rmSync(tmp, { recursive: true, force: true })
    }
}

function syncEntities() {
    const current = entitiesHash()
    const recorded = fs.existsSync(ENTITIES_LOCK) ? JSON.parse(fs.readFileSync(ENTITIES_LOCK, 'utf8')).inputsHash : null
    if (current === recorded) {
        step('entities: MIT migrations unchanged, entities kept')
        return
    }
    if (!args['regen-entities']) {
        fail('entities: MIT migrations changed since the entities were generated; rerun with --regen-entities')
    }
    const apiRoot = path.join(target, 'packages/server/api')
    const schemaFile = path.join(os.tmpdir(), `librepieces-schema-${process.pid}.json`)
    const tsx = path.join(target, 'node_modules/tsx/dist/cli.mjs')
    run({
        label: 'schema dump',
        cmd: process.execPath,
        cmdArgs: [tsx, 'librepieces-tools/schema-tool.ts', 'dump', path.join(toolsDir, 'entity-tables.json'), schemaFile],
        cwd: apiRoot,
        env: { ...process.env, AP_EDITION: 'ce', AP_DB_TYPE: 'PGLITE' },
    })
    run({ label: 'generate-entities', cmd: process.execPath, cmdArgs: [path.join(toolsDir, 'generate-entities.mjs'), schemaFile, target] })
    fs.rmSync(schemaFile, { force: true })
    writeEntitiesLock()
}

function verify() {
    const leftovers = config.forbidden.filter((p) => fs.existsSync(path.join(target, p)))
    if (leftovers.length > 0) fail(`Enterprise paths still present: ${leftovers.join(', ')}`)

    const again = spawnSync(process.execPath, [path.join(toolsDir, 'strip-ee.mjs'), target], { encoding: 'utf8' })
    const notIdempotent = again.stdout.split('\n').filter((l) => l.startsWith('changed'))
    if (again.status !== 0 || notIdempotent.length > 0) fail(`strip-ee is not idempotent:\n${again.stdout}${again.stderr}`)

    run({ label: 'rewrite-imports --check', cmd: process.execPath, cmdArgs: [path.join(toolsDir, 'rewrite-imports.mjs'), target, '--check'], quiet: true })

    const scan = spawnSync(process.execPath, [path.join(toolsDir, 'scan-broken.mjs'), target], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    const broken = JSON.parse(scan.stdout).filter((b) => isLayerImport(b.spec))
    if (broken.length > 0) {
        fail(`imports that no longer resolve (the facade needs these):\n${broken.map((b) => `  ${b.file}:${b.line} ${b.spec} {${b.names.join(', ')}}`).join('\n')}`)
    }
    step('verified: no Enterprise paths, scripts idempotent, every import of the LibrePieces layer resolves')
}

function upstreamRecord({ commit }) {
    const lines = [`commit=${commit}`, `ref=${args.ref}`]
    if (args['upstream-url']) lines.push(`repository=${args['upstream-url']}`)
    return lines.join('\n') + '\n'
}

function writeEntitiesLock() {
    fs.writeFileSync(ENTITIES_LOCK, JSON.stringify({ inputsHash: entitiesHash() }, null, 4) + '\n')
}

function entitiesHash() {
    const hash = crypto.createHash('sha256')
    const files = ENTITY_INPUTS.flatMap((p) => listFiles(path.join(target, p))).sort()
    for (const f of files) {
        hash.update(rel(f))
        hash.update('\0')
        hash.update(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))
        hash.update('\0')
    }
    return hash.digest('hex')
}

function listFiles(p) {
    if (!fs.existsSync(p)) return []
    if (fs.statSync(p).isFile()) return [p]
    return fs.readdirSync(p, { withFileTypes: true }).flatMap((e) => listFiles(path.join(p, e.name)))
}

function removeEmptyDirs(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name === '.git' || e.name === 'node_modules') continue
        const p = path.join(dir, e.name)
        removeEmptyDirs(p)
        if (fs.readdirSync(p).length === 0) fs.rmdirSync(p)
    }
}

function isLayerImport(spec) {
    return spec === 'ee-embed-sdk' || /(^|\/)(librepieces\/facade|ee)(\/|$)/.test(spec)
}

function isOwned(file) {
    return config.owned.some((o) => file === o || file.startsWith(o + '/'))
}

function git({ cwd, args: gitArgs, env }) {
    const r = spawnSync('git', gitArgs, { cwd, env: env ?? process.env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (r.status !== 0) fail(`git ${gitArgs.join(' ')} failed:\n${r.stderr}`)
    return r.stdout
}

function run({ label, cmd, cmdArgs, cwd, env, quiet }) {
    const r = spawnSync(cmd, cmdArgs, { cwd: cwd ?? target, env: env ?? process.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (r.status !== 0) fail(`${label} failed:\n${r.stdout}${r.stderr}`)
    if (!quiet) {
        const tail = r.stdout.trim().split('\n').slice(-1)[0] ?? ''
        step(`${label}: ${tail}`)
    }
}

function rel(p) {
    return path.relative(target, p).split(path.sep).join('/')
}

function step(msg) {
    console.log(`- ${msg}`)
}

function fail(msg, code = 1) {
    console.error(`\nSYNC FAILED: ${msg}`)
    process.exit(code)
}

function parseArgs(list) {
    return list.reduce((acc, a, i) => {
        if (!a.startsWith('--')) return acc
        const next = list[i + 1]
        const hasValue = next !== undefined && !next.startsWith('--')
        return { ...acc, [a.slice(2)]: hasValue ? next : true }
    }, {})
}
