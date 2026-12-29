#!/usr/bin/env node
// License watch for the upstream sync.
//
//   checkLicense: the root LICENSE must match the text recorded in license.lock.json. It defines which
//                 directories are Enterprise, so any change stops the sync until a person reviews it.
//   scanChanges:  between two upstream commits, reports what a person should look at before merging:
//                 license files added or changed, package.json license fields that are not MIT or changed,
//                 new directories named ee, and added lines with license or restriction wording.
//
// Usage: node tools/librepieces/license-guard.mjs --upstream <git dir> --from <ref> --to <ref> [--target <dir>]

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LICENSE_FILE_RE = /^(licen[cs]e|copying|notice)(\.(md|txt|rst|markdown))?$|^(licen[cs]e|copying)[-.](mit|apache[\w.-]*|bsd[\w.-]*|l?gpl[\w.-]*|mpl[\w.-]*|isc)(\.(md|txt))?$/i
const MARKER_RE = /SPDX-License-Identifier|\bproprietary\b|all rights reserved|commercial licen[cs]e|enterprise licen[cs]e|licensed under|license agreement|copyright\s*(\(c\)|©|\d{4})|not for (re)?distribution/i
const SKIP_MARKER_PATHS = [/(^|\/)(i18n|locales)\//, /(^|\/)bun\.lock$/, /(^|\/)package-lock\.json$/, /\.(png|jpe?g|gif|svg|ico|woff2?|ttf|pdf|zip)$/i]
const MAX_MARKERS_PER_FILE = 3
const MAX_MARKERS = 200

export const licenseGuard = {
    checkLicense({ upstream, commit, lockFile }) {
        const current = sha256(gitShow({ upstream, ref: `${commit}:LICENSE` }) ?? '')
        const recorded = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')).LICENSE : null
        return { ok: current === recorded, current, recorded }
    },

    recordLicense({ upstream, commit, lockFile }) {
        const current = sha256(gitShow({ upstream, ref: `${commit}:LICENSE` }) ?? '')
        fs.writeFileSync(lockFile, JSON.stringify({ LICENSE: current, commit }, null, 4) + '\n')
        return current
    },

    scanChanges({ upstream, from, to, forbidden }) {
        const isForbidden = (f) => forbidden.some((p) => f === p || f.startsWith(p + '/'))
        const entries = nameStatus({ upstream, from, to }).filter((e) => !isForbidden(e.path))
        return [
            ...licenseFileFindings({ entries }),
            ...packageLicenseFindings({ upstream, from, to, entries }),
            ...newEeDirFindings({ upstream, from, to, isForbidden }),
            ...markerFindings({ upstream, from, to, isForbidden }),
        ]
    },

    changelog({ history, from, to }) {
        const r = spawnSync('git', ['log', '--no-merges', '--format=%H%x00%as%x00%an%x00%s%x00%b%x1e', `${from}..${to}`], { cwd: history, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
        if (r.status !== 0) return null
        return r.stdout.split('\x1e').map((rec) => rec.replace(/^\n/, '')).filter(Boolean).map((rec) => {
            const [sha, date, author, subject, body] = rec.split('\0')
            return { sha, date, author, subject, body: (body ?? '').trim() }
        })
    },

    hasCommit({ upstream, ref }) {
        return spawnSync('git', ['cat-file', '-e', `${ref}^{commit}`], { cwd: upstream }).status === 0
    },
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    cli()
}

function cli() {
    const argv = process.argv.slice(2)
    const opt = (name) => argv[argv.indexOf(`--${name}`) + 1]
    const upstream = path.resolve(opt('upstream'))
    const target = path.resolve(argv.includes('--target') ? opt('target') : '.')
    const config = JSON.parse(fs.readFileSync(path.join(target, 'tools/librepieces/owned-paths.json'), 'utf8'))
    const findings = licenseGuard.scanChanges({ upstream, from: opt('from'), to: opt('to'), forbidden: config.forbidden })
    const license = licenseGuard.checkLicense({ upstream, commit: opt('to'), lockFile: path.join(target, 'tools/librepieces/license.lock.json') })
    console.log(JSON.stringify({ license, findings }, null, 2))
}

function licenseFileFindings({ entries }) {
    return entries
        .filter((e) => e.path !== 'LICENSE' && LICENSE_FILE_RE.test(path.posix.basename(e.path)) && (e.status === 'A' || e.status === 'M'))
        .map((e) => ({ kind: 'license-file', path: e.path, detail: e.status === 'A' ? 'added' : 'changed' }))
}

function packageLicenseFindings({ upstream, from, to, entries }) {
    return entries
        .filter((e) => path.posix.basename(e.path) === 'package.json' && (e.status === 'A' || e.status === 'M'))
        .flatMap((e) => {
            const after = licenseField(gitShow({ upstream, ref: `${to}:${e.path}` }))
            const before = e.status === 'M' ? licenseField(gitShow({ upstream, ref: `${from}:${e.path}` })) : undefined
            if (after === undefined) return []
            if (e.status === 'A' && after === 'MIT') return []
            if (e.status === 'M' && after === before) return []
            const detail = e.status === 'A' ? `new package with license ${after}` : `license ${before ?? '(none)'} -> ${after}`
            return [{ kind: 'package-license', path: e.path, detail }]
        })
}

function newEeDirFindings({ upstream, from, to, isForbidden }) {
    const eeDirs = (ref) => new Set(git({ upstream, args: ['ls-tree', '-r', '-d', '--name-only', ref] }).split('\n').filter((d) => path.posix.basename(d) === 'ee'))
    const before = eeDirs(from)
    return [...eeDirs(to)]
        .filter((d) => !before.has(d) && !isForbidden(d))
        .map((d) => ({ kind: 'ee-dir', path: d, detail: 'new directory named ee (MIT by the current LICENSE; check it is not meant to be Enterprise)' }))
}

function markerFindings({ upstream, from, to, isForbidden }) {
    const diff = git({ upstream, args: ['diff', '-U0', '--no-color', '--no-renames', '--no-ext-diff', from, to] })
    const perFile = new Map()
    const findings = []
    let file = null
    for (const line of diff.split('\n')) {
        if (line.startsWith('+++ ')) {
            file = line.startsWith('+++ b/') ? line.slice(6) : null
            continue
        }
        if (!file || !line.startsWith('+') || isForbidden(file) || SKIP_MARKER_PATHS.some((re) => re.test(file))) continue
        if (!MARKER_RE.test(line)) continue
        const count = perFile.get(file) ?? 0
        if (count >= MAX_MARKERS_PER_FILE || findings.length >= MAX_MARKERS) continue
        perFile.set(file, count + 1)
        findings.push({ kind: 'marker', path: file, detail: line.slice(1).trim().slice(0, 160) })
    }
    return findings
}

function nameStatus({ upstream, from, to }) {
    const parts = git({ upstream, args: ['diff', '--name-status', '-z', '--no-renames', from, to] }).split('\0').filter(Boolean)
    const pairs = []
    for (let i = 0; i + 1 < parts.length; i += 2) pairs.push({ status: parts[i][0], path: parts[i + 1] })
    return pairs
}

function licenseField(json) {
    if (json === null) return undefined
    try {
        const pkg = JSON.parse(json)
        if (typeof pkg.license === 'string') return pkg.license
        if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type
        return undefined
    }
    catch {
        return undefined
    }
}

function gitShow({ upstream, ref }) {
    const r = spawnSync('git', ['show', ref], { cwd: upstream, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    return r.status === 0 ? r.stdout : null
}

function git({ upstream, args }) {
    const r = spawnSync('git', args, { cwd: upstream, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`)
    return r.stdout
}

function sha256(text) {
    return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex')
}
