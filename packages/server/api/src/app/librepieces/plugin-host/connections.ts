import { ActivepiecesError, apId, ErrorCode, isNil } from '@activepieces/core-utils'
import {
    AppConnectionScope,
    AppConnectionStatus,
    AppConnectionWithoutSensitiveData,
    ApplicationEventName,
    PlatformRole,
    UpdateGlobalConnectionValueRequestBody,
    UpsertGlobalConnectionRequestBody,
} from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { In, IsNull, Not } from 'typeorm'
import { appConnectionService } from '../../app-connection/app-connection-service/app-connection-service'
import { databaseConnection } from '../../database/database-connection'
import { applicationEvents } from '../../helper/application-events'
import { platformService } from '../../platform/platform.service'
import { projectRepo } from '../../project/project-repo'
import { userService } from '../../user/user-service'
import {
    GlobalConnectionInput,
    GlobalConnectionPage,
    GlobalConnectionRecord,
    GlobalConnectionUpdate,
    ListGlobalConnectionsParams,
    PluginConnections,
    PluginPrincipal,
} from '../sdk/server'
import { pluginPlan } from './plan'

export const pluginConnections = {
    forPlugin({ log }: { pluginId: string, log: FastifyBaseLogger }): PluginConnections {
        return {
            listGlobal: async (params) => listGlobal({ params, log }),
            upsertGlobal: async ({ principal, ip, input }) => upsertGlobal({ principal, ip, input, log }),
            updateGlobal: async ({ principal, id, update }) => updateGlobal({ principal, id, update, log }),
            deleteGlobal: async ({ principal, ip, id }) => deleteGlobal({ principal, ip, id, log }),
        }
    },

    async applyProjectSelection({ platformId, projectId, externalIds, userId, mode, log }: ApplyProjectSelectionParams): Promise<void> {
        if (isNil(externalIds) || !pluginPlan.isGranted({ feature: 'globalConnectionsEnabled' })) {
            return
        }
        const user = await userService(log).getOneOrFail({ id: userId })
        if (user.platformId !== platformId || user.platformRole !== PlatformRole.ADMIN) {
            return
        }
        const manager = databaseConnection().manager
        await manager.query(
            'UPDATE "app_connection" SET "projectIds" = array_append("projectIds", $1::varchar) WHERE "platformId" = $2 AND "scope" = $3 AND "externalId" = ANY($4::varchar[]) AND NOT ($1::varchar = ANY("projectIds"))',
            [projectId, platformId, AppConnectionScope.PLATFORM, externalIds],
        )
        if (mode === 'replace') {
            await manager.query(
                'UPDATE "app_connection" SET "projectIds" = array_remove("projectIds", $1::varchar) WHERE "platformId" = $2 AND "scope" = $3 AND NOT ("externalId" = ANY($4::varchar[])) AND $1::varchar = ANY("projectIds")',
                [projectId, platformId, AppConnectionScope.PLATFORM, externalIds],
            )
        }
        log.info({ project: { id: projectId }, platform: { id: platformId }, mode, count: externalIds.length }, '[pluginHost] Global connections applied to project')
    },
}

async function listGlobal({ params, log }: { params: ListGlobalConnectionsParams, log: FastifyBaseLogger }): Promise<GlobalConnectionPage> {
    const page = await appConnectionService(log).list({
        projectId: null,
        platformId: params.platformId,
        scope: AppConnectionScope.PLATFORM,
        pieceNames: params.pieceNames,
        displayName: params.displayName,
        status: toStatuses({ values: params.statuses }),
        cursorRequest: params.cursor,
        limit: params.limit,
        externalIds: undefined,
    })
    return {
        data: page.data.map((connection) => toRecord({ connection: appConnectionService(log).removeSensitiveData(connection) })),
        next: page.next ?? null,
        previous: page.previous ?? null,
    }
}

async function upsertGlobal({ principal, ip, input, log }: { principal: PluginPrincipal, ip: string, input: GlobalConnectionInput, log: FastifyBaseLogger }): Promise<GlobalConnectionRecord> {
    const parsed = UpsertGlobalConnectionRequestBody.safeParse({ ...input, scope: AppConnectionScope.PLATFORM })
    if (!parsed.success) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: parsed.error.message } })
    }
    const body = parsed.data
    const connection = await appConnectionService(log).upsert({
        platformId: principal.platformId,
        projectIds: await withoutDeletedProjects({ platformId: principal.platformId, projectIds: body.projectIds }),
        externalId: body.externalId ?? apId(),
        displayName: body.displayName,
        pieceName: body.pieceName,
        ownerId: await ownerIdOf({ principal, log }),
        scope: AppConnectionScope.PLATFORM,
        type: body.type,
        value: body.value,
        metadata: body.metadata,
        pieceVersion: body.pieceVersion,
        preSelectForNewProjects: body.preSelectForNewProjects,
    })
    applicationEvents(log).sendUserEvent({ platformId: principal.platformId, userId: principal.userId, ip, fallBackToProjectOwner: false }, {
        action: ApplicationEventName.CONNECTION_UPSERTED,
        data: { connection },
    })
    return toRecord({ connection })
}

async function updateGlobal({ principal, id, update, log }: { principal: PluginPrincipal, id: string, update: GlobalConnectionUpdate, log: FastifyBaseLogger }): Promise<GlobalConnectionRecord> {
    const parsed = UpdateGlobalConnectionValueRequestBody.safeParse(update)
    if (!parsed.success) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: parsed.error.message } })
    }
    const connection = await appConnectionService(log).update({
        id,
        platformId: principal.platformId,
        projectIds: null,
        scope: AppConnectionScope.PLATFORM,
        request: {
            displayName: parsed.data.displayName,
            projectIds: isNil(parsed.data.projectIds) ? null : await withoutDeletedProjects({ platformId: principal.platformId, projectIds: parsed.data.projectIds }),
            metadata: parsed.data.metadata,
            preSelectForNewProjects: parsed.data.preSelectForNewProjects,
        },
    })
    return toRecord({ connection })
}

async function deleteGlobal({ principal, ip, id, log }: { principal: PluginPrincipal, ip: string, id: string, log: FastifyBaseLogger }): Promise<void> {
    const connection = await appConnectionService(log).getOneOrThrowWithoutValue({ id, platformId: principal.platformId, projectId: null })
    if (connection.scope !== AppConnectionScope.PLATFORM) {
        throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'AppConnection', entityId: id } })
    }
    await appConnectionService(log).delete({ id, platformId: principal.platformId, scope: AppConnectionScope.PLATFORM, projectId: null })
    applicationEvents(log).sendUserEvent({ platformId: principal.platformId, userId: principal.userId, ip, fallBackToProjectOwner: false }, {
        action: ApplicationEventName.CONNECTION_DELETED,
        data: { connection },
    })
}

async function withoutDeletedProjects({ platformId, projectIds }: { platformId: string, projectIds: string[] }): Promise<string[]> {
    if (projectIds.length === 0) {
        return projectIds
    }
    const deleted = await projectRepo().find({ where: { id: In(projectIds), platformId, deleted: Not(IsNull()) }, withDeleted: true, select: ['id'] })
    const deletedIds = new Set(deleted.map((project) => project.id))
    return projectIds.filter((id) => !deletedIds.has(id))
}

async function ownerIdOf({ principal, log }: { principal: PluginPrincipal, log: FastifyBaseLogger }): Promise<string | null> {
    if (!isNil(principal.userId)) {
        return principal.userId
    }
    const platform = await platformService(log).getOneOrThrow(principal.platformId)
    return platform.ownerId
}

function toStatuses({ values }: { values: string[] | undefined }): AppConnectionStatus[] | undefined {
    if (isNil(values)) {
        return undefined
    }
    return values.map((value) => {
        const status = Object.values(AppConnectionStatus).find((candidate) => candidate === value)
        if (isNil(status)) {
            throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: `Unknown connection status ${value}` } })
        }
        return status
    })
}

function toRecord({ connection }: { connection: AppConnectionWithoutSensitiveData }): GlobalConnectionRecord {
    return {
        id: connection.id,
        created: connection.created,
        updated: connection.updated,
        externalId: connection.externalId,
        displayName: connection.displayName,
        type: connection.type,
        pieceName: connection.pieceName,
        pieceVersion: connection.pieceVersion,
        projectIds: connection.projectIds,
        platformId: connection.platformId ?? null,
        scope: connection.scope,
        status: connection.status,
        ownerId: connection.ownerId ?? null,
        owner: isNil(connection.owner) ? null : { ...connection.owner },
        metadata: connection.metadata ?? null,
        flowIds: connection.flowIds ?? null,
        preSelectForNewProjects: connection.preSelectForNewProjects,
        usingSecretManager: connection.usingSecretManager,
    }
}

type ApplyProjectSelectionParams = {
    platformId: string
    projectId: string
    externalIds: string[] | undefined
    userId: string
    mode: 'add' | 'replace'
    log: FastifyBaseLogger
}
