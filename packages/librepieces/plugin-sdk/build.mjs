#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..', '..')
const SOURCES = {
    server: path.join(ROOT, 'packages', 'server', 'api', 'src', 'app', 'librepieces', 'sdk', 'server.ts'),
    web: path.join(ROOT, 'packages', 'web', 'src', 'librepieces', 'sdk', 'web.ts'),
}
const REACT_TYPES = path.join(ROOT, 'packages', 'web', 'node_modules', '@types', 'react')
const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
const STAGE = path.join(HERE, '.build')
const DIST = path.join(HERE, 'dist')

const pkg = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'))
for (const [half, file] of Object.entries(SOURCES)) {
    const declared = /export const (?:WEB_)?SDK_VERSION = '([^']+)'/.exec(fs.readFileSync(file, 'utf8'))
    if (declared === null || declared[1] !== pkg.version) {
        fail(`${half} SDK declares ${declared?.[1] ?? 'no version'}, package.json is ${pkg.version}`)
    }
}

fs.rmSync(STAGE, { recursive: true, force: true })
fs.rmSync(DIST, { recursive: true, force: true })
fs.mkdirSync(STAGE, { recursive: true })
fs.copyFileSync(SOURCES.server, path.join(STAGE, 'server.ts'))
fs.copyFileSync(SOURCES.web, path.join(STAGE, 'web.ts'))

compile({ file: 'server.ts', module: 'commonjs', outDir: path.join(STAGE, 'cjs') })
compile({ file: 'web.ts', module: 'es2022', outDir: path.join(STAGE, 'esm') })

fs.mkdirSync(DIST, { recursive: true })
fs.copyFileSync(path.join(STAGE, 'cjs', 'server.js'), path.join(DIST, 'server.js'))
fs.copyFileSync(path.join(STAGE, 'cjs', 'server.d.ts'), path.join(DIST, 'server.d.ts'))
fs.copyFileSync(path.join(STAGE, 'esm', 'web.js'), path.join(DIST, 'web.mjs'))
fs.copyFileSync(path.join(STAGE, 'esm', 'web.d.ts'), path.join(DIST, 'web.d.ts'))
fs.rmSync(STAGE, { recursive: true, force: true })
console.log(`built @librepieces/plugin-sdk ${pkg.version}`)

if (process.argv.includes('--pack')) {
    const packed = spawnSync('npm', ['pack', '--pack-destination', HERE], { cwd: HERE, stdio: 'inherit', shell: process.platform === 'win32' })
    if (packed.status !== 0) {
        fail('npm pack failed')
    }
}

function compile({ file, module, outDir }) {
    const tsconfig = path.join(STAGE, `tsconfig.${module}.json`)
    fs.writeFileSync(tsconfig, JSON.stringify({
        compilerOptions: {
            target: 'es2022',
            module,
            moduleResolution: module === 'commonjs' ? 'node10' : 'bundler',
            declaration: true,
            strict: true,
            skipLibCheck: true,
            outDir,
            rootDir: STAGE,
            types: [],
            baseUrl: STAGE,
            paths: { react: [path.join(REACT_TYPES, 'index.d.ts')] },
        },
        files: [path.join(STAGE, file)],
    }))
    const result = spawnSync(process.execPath, [TSC, '-p', tsconfig], { stdio: 'inherit' })
    if (result.status !== 0) {
        fail(`tsc failed for ${file}`)
    }
}

function fail(message) {
    console.error(`[plugin-sdk] ${message}`)
    process.exit(1)
}
