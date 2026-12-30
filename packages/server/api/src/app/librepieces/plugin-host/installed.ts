import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { ServerPlugin } from '../sdk/server'

export const installedPlugins = {
    directory(): string | null {
        const fromEnv = process.env.LP_PLUGINS_DIR
        if (fromEnv) {
            return fs.existsSync(fromEnv) ? path.resolve(fromEnv) : null
        }
        return findUpward({ start: __dirname, relative: path.join('packages', 'librepieces', 'plugins', 'installed') })
    },

    list(): InstalledPlugin[] {
        const dir = installedPlugins.directory()
        if (dir === null) {
            return []
        }
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => readManifest({ root: path.join(dir, entry.name) }))
    },

    loadServer({ plugin }: { plugin: InstalledPlugin }): ServerPlugin {
        if (plugin.serverEntry === null) {
            throw new Error(`Plugin ${plugin.id} has no server entry`)
        }
        const loaded: unknown = createRequire(__filename)(plugin.serverEntry)
        const candidate = isRecord(loaded) && 'default' in loaded ? loaded.default : loaded
        if (!isServerPlugin(candidate)) {
            throw new Error(`Plugin ${plugin.id}: ${plugin.serverEntry} does not export a server plugin`)
        }
        if (candidate.id !== plugin.id) {
            throw new Error(`Plugin ${plugin.id}: server entry declares id "${candidate.id}"`)
        }
        return candidate
    },
}

function findUpward({ start, relative }: { start: string, relative: string }): string | null {
    const candidate = path.join(start, relative)
    if (fs.existsSync(candidate)) {
        return candidate
    }
    const parent = path.dirname(start)
    return parent === start ? null : findUpward({ start: parent, relative })
}

function readManifest({ root }: { root: string }): InstalledPlugin {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    if (!isRecord(parsed) || typeof parsed.version !== 'string' || !isRecord(parsed.librepieces)) {
        throw new Error(`${root}/package.json has no "version" or "librepieces" field`)
    }
    const manifest = parsed.librepieces
    if (typeof manifest.id !== 'string' || typeof manifest.sdk !== 'string') {
        throw new Error(`${root}/package.json: "librepieces" needs "id" and "sdk"`)
    }
    return {
        id: manifest.id,
        version: parsed.version,
        sdkRange: manifest.sdk,
        root,
        serverEntry: typeof manifest.server === 'string' ? path.join(root, manifest.server) : null,
    }
}

function isServerPlugin(value: unknown): value is ServerPlugin {
    return isRecord(value) && typeof value.id === 'string' && typeof value.register === 'function'
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

export type InstalledPlugin = {
    id: string
    version: string
    sdkRange: string
    root: string
    serverEntry: string | null
}
