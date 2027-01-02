#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const INSTALLED = path.join(HERE, 'installed')
const CACHE = path.join(HERE, '.cache')
const watch = process.argv.includes('--watch')
const RESERVED_FILES = ['server.cjs', 'web.js', 'package.json', '.sha256']

const remote = readJson(path.join(HERE, 'plugins.json'), { plugins: [] }).plugins
const local = readJson(path.join(HERE, 'plugins.local.json'), { plugins: {} }).plugins

const wanted = new Map()
for (const entry of remote) {
    wanted.set(entry.id, { kind: 'remote', ...entry })
}
for (const [id, dir] of Object.entries(local)) {
    wanted.set(id, { kind: 'local', id, dir: path.resolve(HERE, dir) })
}

fs.mkdirSync(INSTALLED, { recursive: true })
for (const name of fs.readdirSync(INSTALLED)) {
    if (!name.startsWith('.') && !wanted.has(name)) {
        fs.rmSync(path.join(INSTALLED, name), { recursive: true, force: true })
        console.log(`removed  ${name}`)
    }
}

for (const entry of wanted.values()) {
    if (entry.kind === 'remote') {
        await installRemote(entry)
    }
    else {
        installLocal(entry)
    }
}

if (watch) {
    for (const entry of wanted.values()) {
        if (entry.kind === 'local') {
            watchLocal(entry)
        }
    }
    console.log('watching local plugins, Ctrl+C to stop')
}

async function installRemote({ id, version, url, sha256 }) {
    if (!/^https:\/\//.test(url) || !/^[a-f0-9]{64}$/.test(sha256)) {
        fail(`${id}: plugins.json needs an https url and a sha256`)
    }
    const target = path.join(INSTALLED, id)
    const current = readJson(path.join(target, 'package.json'), null)
    if (current !== null && current.version === version && fs.existsSync(path.join(target, '.sha256')) && fs.readFileSync(path.join(target, '.sha256'), 'utf8') === sha256) {
        console.log(`ok       ${id}@${version}`)
        return
    }
    fs.mkdirSync(CACHE, { recursive: true })
    const archive = path.join(CACHE, `${id}-${version}.tgz`)
    if (!fs.existsSync(archive) || hash(archive) !== sha256) {
        const response = await fetch(url, { redirect: 'follow' })
        if (!response.ok) {
            fail(`${id}: download failed with ${response.status}`)
        }
        fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()))
    }
    const actual = hash(archive)
    if (actual !== sha256) {
        fs.rmSync(archive, { force: true })
        fail(`${id}: sha256 mismatch, expected ${sha256}, got ${actual}`)
    }
    const unpacked = fs.mkdtempSync(path.join(os.tmpdir(), `lp-plugin-${id}-`))
    const tar = spawnSync('tar', ['-xzf', '-'], { cwd: unpacked, input: fs.readFileSync(archive), stdio: ['pipe', 'inherit', 'inherit'] })
    if (tar.status !== 0) {
        fail(`${id}: could not extract ${archive}`)
    }
    place({ id, source: path.join(unpacked, 'package'), expectedVersion: version })
    fs.writeFileSync(path.join(target, '.sha256'), sha256)
    fs.rmSync(unpacked, { recursive: true, force: true })
    console.log(`installed ${id}@${version}`)
}

function installLocal({ id, dir }) {
    place({ id, source: dir, expectedVersion: null })
    console.log(`linked   ${id} from ${dir}`)
}

function watchLocal(entry) {
    let timer = null
    const manifest = readManifest({ id: entry.id, source: entry.dir })
    const files = [manifest.server, manifest.web, ...manifest.assets].filter(Boolean).map((rel) => path.join(entry.dir, rel))
    for (const dir of new Set(files.map((file) => path.dirname(file)))) {
        fs.mkdirSync(dir, { recursive: true })
        fs.watch(dir, () => {
            clearTimeout(timer)
            timer = setTimeout(() => {
                try {
                    installLocal(entry)
                }
                catch (error) {
                    console.error(error.message)
                }
            }, 200)
        })
    }
}

function place({ id, source, expectedVersion }) {
    const manifest = readManifest({ id, source })
    if (expectedVersion !== null && manifest.version !== expectedVersion) {
        fail(`${id}: archive has version ${manifest.version}, plugins.json says ${expectedVersion}`)
    }
    const target = path.join(INSTALLED, id)
    const staging = `${target}.tmp`
    fs.rmSync(staging, { recursive: true, force: true })
    fs.mkdirSync(staging, { recursive: true })
    const librepieces = { id, sdk: manifest.sdk }
    if (manifest.server) {
        fs.copyFileSync(path.join(source, manifest.server), path.join(staging, 'server.cjs'))
        librepieces.server = 'server.cjs'
    }
    if (manifest.web) {
        fs.copyFileSync(path.join(source, manifest.web), path.join(staging, 'web.js'))
        librepieces.web = 'web.js'
    }
    if (manifest.assets.length > 0) {
        for (const rel of manifest.assets) {
            fs.copyFileSync(path.join(source, rel), path.join(staging, path.basename(rel)))
        }
        librepieces.assets = manifest.assets.map((rel) => path.basename(rel))
    }
    fs.writeFileSync(path.join(staging, 'package.json'), `${JSON.stringify({ name: manifest.name, version: manifest.version, private: true, librepieces }, null, 2)}\n`)
    fs.rmSync(target, { recursive: true, force: true })
    fs.renameSync(staging, target)
}

function readManifest({ id, source }) {
    const pkg = readJson(path.join(source, 'package.json'), null)
    if (pkg === null || typeof pkg.librepieces !== 'object' || pkg.librepieces === null) {
        fail(`${id}: ${source}/package.json has no "librepieces" field`)
    }
    const { id: declared, sdk, server, web, assets = [] } = pkg.librepieces
    if (declared !== id) {
        fail(`${id}: package declares id "${declared}"`)
    }
    if (typeof sdk !== 'string') {
        fail(`${id}: "librepieces.sdk" is missing`)
    }
    if (!server && !web) {
        fail(`${id}: "librepieces" declares neither "server" nor "web"`)
    }
    if (!Array.isArray(assets) || assets.some((rel) => typeof rel !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(rel) || rel.split('/').includes('..'))) {
        fail(`${id}: "librepieces.assets" must list relative file paths inside the package`)
    }
    const names = assets.map((rel) => path.basename(rel))
    if (new Set(names).size !== names.length || names.some((name) => RESERVED_FILES.includes(name))) {
        fail(`${id}: "librepieces.assets" file names must be unique and not ${RESERVED_FILES.join(', ')}`)
    }
    for (const rel of [server, web, ...assets].filter(Boolean)) {
        if (!fs.existsSync(path.join(source, rel))) {
            fail(`${id}: ${rel} not found in ${source}, build the plugin first`)
        }
    }
    return { name: pkg.name, version: pkg.version, sdk, server, web, assets }
}

function hash(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function readJson(file, fallback) {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
}

function fail(message) {
    console.error(`[plugins] ${message}`)
    process.exit(1)
}
