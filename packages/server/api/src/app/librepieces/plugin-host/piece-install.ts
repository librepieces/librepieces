import { ActivepiecesError, isNil, tryCatch } from '@activepieces/core-utils'
import { apVersionUtil } from '@activepieces/server-utils'
import { EXACT_VERSION_REGEX, PackageType, PieceScope } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import semVer from 'semver'
import { pieceMetadataService } from '../../pieces/metadata/piece-metadata-service'
import { pieceInstallService } from '../../pieces/piece-install-service'
import { PieceAvailability, PieceInstallResult, PieceRef, ProjectPieces } from '../sdk/server'

export const pluginPieceInstall = {
    forPlugin({ log }: { log: FastifyBaseLogger }): ProjectPieces {
        return {
            currentRelease: () => apVersionUtil.getCurrentRelease(),
            availability: async ({ platformId, pieces }) => availability({ platformId, pieces, log }),
            install: async ({ platformId, name, version }) => install({ platformId, name, version, log }),
            installArchive: async ({ platformId, name, version, archive }) => installArchive({ platformId, name, version, archive, log }),
        }
    },
}

async function availability({ platformId, pieces, log }: { platformId: string, pieces: PieceRef[], log: FastifyBaseLogger }): Promise<PieceAvailability[]> {
    const registry = await pieceMetadataService(log).registry({ release: apVersionUtil.getCurrentRelease(), platformId })
    return pieces.map((piece) => {
        const versions = registry.filter((entry) => entry.name === piece.name).map((entry) => entry.version)
        const range = semVer.validRange(piece.version)
        const resolved = isNil(range) ? null : semVer.maxSatisfying(versions, range)
        return {
            name: piece.name,
            version: piece.version,
            resolvedVersion: resolved,
            installedVersions: versions,
            installableVersion: installableVersionOf({ version: piece.version }),
        }
    })
}

async function install({ platformId, name, version, log }: { platformId: string, name: string, version: string, log: FastifyBaseLogger }): Promise<PieceInstallResult> {
    if (!EXACT_VERSION_REGEX.test(version)) {
        return { ok: false, message: `${name}@${version} is not an exact version` }
    }
    const result = await tryCatch(async () => pieceInstallService(log).installPiece(platformId, {
        packageType: PackageType.REGISTRY,
        scope: PieceScope.PLATFORM,
        pieceName: name,
        pieceVersion: version,
    }))
    if (result.error !== null) {
        return { ok: false, message: messageOf({ error: result.error }) }
    }
    log.info({ piece: { name: result.data.name, version: result.data.version }, platform: { id: platformId } }, '[pluginHost] Plugin installed a piece version')
    return { ok: true, name: result.data.name, version: result.data.version }
}

async function installArchive({ platformId, name, version, archive, log }: { platformId: string, name: string, version: string, archive: Uint8Array, log: FastifyBaseLogger }): Promise<PieceInstallResult> {
    if (!EXACT_VERSION_REGEX.test(version)) {
        return { ok: false, message: `${name}@${version} is not an exact version` }
    }
    const result = await tryCatch(async () => pieceInstallService(log).installPiece(platformId, {
        packageType: PackageType.ARCHIVE,
        scope: PieceScope.PLATFORM,
        pieceName: name,
        pieceVersion: version,
        pieceArchive: { type: 'file', filename: `${name.replace(/[^A-Za-z0-9.-]/g, '_')}-${version}.tgz`, mimetype: 'application/gzip', data: Buffer.from(archive) },
    }))
    if (result.error !== null) {
        return { ok: false, message: messageOf({ error: result.error }) }
    }
    log.info({ piece: { name: result.data.name, version: result.data.version }, platform: { id: platformId } }, '[pluginHost] Plugin installed a bundled piece')
    return { ok: true, name: result.data.name, version: result.data.version }
}

function installableVersionOf({ version }: { version: string }): string | null {
    const candidate = version.startsWith('^') || version.startsWith('~') ? version.substring(1) : version
    return EXACT_VERSION_REGEX.test(candidate) ? candidate : null
}

function messageOf({ error }: { error: Error }): string {
    if (error instanceof ActivepiecesError) {
        const params: unknown = error.error.params
        if (typeof params === 'object' && params !== null && 'message' in params && typeof params.message === 'string') {
            return `${error.error.code}: ${params.message}`
        }
    }
    return error.message
}
