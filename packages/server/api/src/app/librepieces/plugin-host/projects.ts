import { isNil, tryCatch } from '@activepieces/core-utils'
import {
    apId,
    AppConnectionScope,
    AppConnectionStatus,
    AppConnectionType,
    FieldState,
    FlowOperationType,
    FlowStatus,
    FlowVersionState,
    ImportFlowRequest,
    PopulatedFlow,
    TableState,
    UpdateTableRequest,
} from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { appConnectionService } from '../../app-connection/app-connection-service/app-connection-service'
import { distributedLock, distributedStore } from '../../database/redis-connections'
import { publishHooksFactory } from '../../flows/flow/flow-publish-hooks'
import { flowService } from '../../flows/flow/flow.service'
import { flowVersionRepo, flowVersionService } from '../../flows/flow-version/flow-version.service'
import { flowFolderService } from '../../flows/folder/folder.service'
import { projectService } from '../../project/project-service'
import { fieldService } from '../../tables/field/field.service'
import { tableService } from '../../tables/table/table.service'
import { projectStateService } from '../facade/projects/project-release/project-state/project-state.service'
import {
    ConnectionSnapshot,
    ExclusiveResult,
    FlowSnapshot,
    FolderSnapshot,
    PluginProjects,
    ProjectContentError,
    ProjectContentOperation,
    ProjectStateSnapshot,
    PublishApprovalGate,
    PublishVersionParams,
    TableSnapshot,
} from '../sdk/server'
import { pluginPieceInstall } from './piece-install'

export const pluginProjects = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): PluginProjects {
        return {
            provideApprovalGate: (gate) => installApprovalGate({ pluginId, gate, log }),
            publishVersion: async (params) => publishVersion({ params, log }),
            unlockVersion: async ({ projectId, flowId, flowVersionId }) => unlockVersion({ projectId, flowId, flowVersionId, log }),
            exportState: async ({ projectId }) => exportState({ projectId, log }),
            applyOperations: async ({ projectId, userId, operations }) => {
                const platformId = await projectService(log).getPlatformId(projectId)
                return distributedLock(log).runExclusive({
                    key: `librepieces:project-content:${projectId}`,
                    timeoutInSeconds: APPLY_LOCK_TIMEOUT_SECONDS,
                    fn: async () => applyAll({ target: { projectId, platformId, userId, log }, operations }),
                })
            },
            tryExclusive: async <T>(params: { projectId: string, name: string, fn: () => Promise<T> }) => tryExclusive({ ...params, log }),
            pieces: pluginPieceInstall.forPlugin({ log }),
        }
    },
}

async function tryExclusive<T>({ projectId, name, fn, log }: { projectId: string, name: string, fn: () => Promise<T>, log: FastifyBaseLogger }): Promise<ExclusiveResult<T>> {
    const key = `librepieces:project-exclusive:${name}:${projectId}`
    const token = apId()
    const acquired = await distributedStore.putIfAbsent(key, token, EXCLUSIVE_TTL_SECONDS)
    if (!acquired) {
        return { acquired: false }
    }
    const result = await tryCatch(fn)
    const released = await tryCatch(async () => {
        const holder = await distributedStore.get<string>(key)
        if (holder === token) {
            await distributedStore.delete(key)
        }
    })
    if (released.error !== null) {
        log.warn({ project: { id: projectId }, lock: name, error: released.error }, '[pluginHost] Could not release a project exclusive lock, it expires on its own')
    }
    if (result.error !== null) {
        throw result.error
    }
    return { acquired: true, value: result.data }
}

function installApprovalGate({ pluginId, gate, log }: { pluginId: string, gate: PublishApprovalGate, log: FastifyBaseLogger }): void {
    if (!isNil(approvalGateOwner) && approvalGateOwner !== pluginId) {
        throw new Error(`[pluginHost] The publish approval gate is already provided by plugin ${approvalGateOwner}`)
    }
    approvalGateOwner = pluginId
    publishHooksFactory.set((hookLog) => ({
        routePublish: async ({ flow, projectId, platformId, userId }) => {
            if (isNil(flow)) {
                return 'PUBLISH_NOW'
            }
            const needsApproval = await gate.needsApproval({ platformId, projectId, flowId: flow.id, userId })
            return needsApproval ? 'NEEDS_APPROVAL' : 'PUBLISH_NOW'
        },
        submitForApproval: async ({ flow, flowVersionToPublish, userId, projectId, platformId, requestedStatus }) => {
            const wasDraft = flowVersionToPublish.state === FlowVersionState.DRAFT
            const locked = wasDraft
                ? await flowVersionService(hookLog).applyOperation({ userId, projectId, platformId, flowVersion: flowVersionToPublish, userOperation: { type: FlowOperationType.LOCK_FLOW, request: {} } })
                : flowVersionToPublish
            const { error } = await tryCatch(async () => gate.submit({ platformId, projectId, flowId: flow.id, flowVersionId: locked.id, userId, requestedStatus: statusName({ status: requestedStatus }) }))
            if (!isNil(error)) {
                if (wasDraft) {
                    await flowVersionRepo().update({ id: locked.id, flowId: flow.id }, { state: FlowVersionState.DRAFT })
                }
                throw error
            }
        },
    }))
    log.info({ plugin: { id: pluginId } }, '[pluginHost] Plugin gates flow publishing behind approval')
}

async function publishVersion({ params, log }: { params: PublishVersionParams, log: FastifyBaseLogger }): Promise<void> {
    const { projectId, flowId, flowVersionId, userId } = params
    const platformId = await projectService(log).getPlatformId(projectId)
    await flowService(log).getOneOrThrow({ id: flowId, projectId })
    const requestedStatus = flowStatusOf({ value: params.status })
    await flowService(log).withStatusLock({
        id: flowId,
        fn: async () => {
            const flowVersionToPublish = await flowVersionService(log).getFlowVersionOrThrow({ flowId, versionId: flowVersionId })
            const { isRepublish, isTriggerUnchanged } = await flowService(log).updatedPublishedVersionId({ id: flowId, userId, projectId, platformId, flowVersionToPublish, requestedStatus })
            await flowService(log).changeStatusHoldingLock({ id: flowId, projectId, newStatus: requestedStatus, isRepublish, isTriggerUnchanged })
        },
    })
    log.info({ flow: { id: flowId, versionId: flowVersionId }, project: { id: projectId } }, '[pluginHost] Approved flow version published')
}

async function unlockVersion({ projectId, flowId, flowVersionId, log }: { projectId: string, flowId: string, flowVersionId: string, log: FastifyBaseLogger }): Promise<void> {
    const flow = await flowService(log).getOneOrThrow({ id: flowId, projectId })
    if (flow.publishedVersionId === flowVersionId) {
        return
    }
    const latest = await flowVersionService(log).getFlowVersionOrThrow({ flowId, versionId: undefined })
    if (latest.id !== flowVersionId || latest.state !== FlowVersionState.LOCKED) {
        return
    }
    await flowVersionRepo().update({ id: flowVersionId, flowId }, { state: FlowVersionState.DRAFT })
}

function statusName({ status }: { status: FlowStatus }): 'ENABLED' | 'DISABLED' {
    switch (status) {
        case FlowStatus.ENABLED:
            return 'ENABLED'
        case FlowStatus.DISABLED:
            return 'DISABLED'
    }
}

async function exportState({ projectId, log }: { projectId: string, log: FastifyBaseLogger }): Promise<ProjectStateSnapshot> {
    const folders = await flowFolderService(log).listAllByProject({ projectId })
    const folderExternalIds = new Map(folders.map((folder) => [folder.id, folder.externalId ?? folder.id]))
    const flows = await flowService(log).list({ projectIds: [projectId], versionState: FlowVersionState.LOCKED, includeTriggerSource: false })
    const connections = await appConnectionService(log).getManyConnectionStates({ projectId })
    return {
        flows: flows.data.map((flow) => toFlowSnapshot({ flow, folderExternalId: isNil(flow.folderId) ? null : folderExternalIds.get(flow.folderId) ?? null })),
        tables: await exportTables({ projectId, log }),
        folders: folders.map((folder) => ({ externalId: folder.externalId ?? folder.id, displayName: folder.displayName, displayOrder: folder.displayOrder })),
        connections: connections.map((connection) => ({ externalId: connection.externalId, pieceName: connection.pieceName, displayName: connection.displayName })),
    }
}

function toFlowSnapshot({ flow, folderExternalId }: { flow: PopulatedFlow, folderExternalId: string | null }): FlowSnapshot {
    return {
        id: flow.id,
        externalId: flow.externalId,
        status: flow.status,
        folderId: flow.folderId ?? null,
        publishedVersionId: flow.publishedVersionId ?? null,
        folderExternalId,
        version: { ...flow.version, schemaVersion: flow.version.schemaVersion ?? null, notes: flow.version.notes },
    }
}

function toTableSnapshot({ state }: { state: TableState }): TableSnapshot {
    return {
        ...state,
        status: state.status ?? null,
        trigger: state.trigger ?? null,
        fields: state.fields.map((field) => ({ ...field, data: field.data ?? null })),
    }
}

async function exportTables({ projectId, log }: { projectId: string, log: FastifyBaseLogger }): Promise<TableSnapshot[]> {
    const tables = await listAllTables({ projectId, cursor: undefined })
    const fieldsByTable = await fieldService.getAllByTableIds({ projectId, tableIds: tables.map((table) => table.id) })
    return tables.map((table) => toTableSnapshot({ state: projectStateService(log).getTableState({ ...table, fields: fieldsByTable.get(table.id) ?? [] }) }))
}

async function listAllTables({ projectId, cursor }: { projectId: string, cursor: string | undefined }): Promise<Awaited<ReturnType<typeof tableService.list>>['data']> {
    const page = await tableService.list({ projectId, cursor, limit: TABLE_PAGE_SIZE, name: undefined, externalIds: undefined, folderId: undefined })
    if (isNil(page.next)) {
        return page.data
    }
    return [...page.data, ...await listAllTables({ projectId, cursor: page.next })]
}

async function applyAll({ target, operations }: { target: ApplyTarget, operations: ProjectContentOperation[] }): Promise<{ errors: ProjectContentError[] }> {
    const ordered = [...operations].sort((a, b) => applyRank({ operation: a }) - applyRank({ operation: b }))
    const errors: ProjectContentError[] = []
    for (const operation of ordered) {
        const { error } = await tryCatch(async () => applyOne({ target, operation }))
        if (!isNil(error)) {
            target.log.warn({ project: { id: target.projectId }, operation: { kind: operation.kind, op: operation.op }, error }, '[pluginHost] Project content operation failed')
            errors.push({ kind: operation.kind, op: operation.op, externalId: externalIdOf({ operation }), message: error instanceof Error ? error.message : String(error) })
        }
    }
    return { errors }
}

async function applyOne({ target, operation }: { target: ApplyTarget, operation: ProjectContentOperation }): Promise<void> {
    switch (operation.kind) {
        case 'folder':
            if (operation.op === 'delete') {
                return flowFolderService(target.log).deleteByExternalId({ projectId: target.projectId, externalId: operation.externalId })
            }
            return upsertFolder({ target, folder: operation.folder })
        case 'connection':
            return upsertConnection({ target, connection: operation.connection })
        case 'table':
            if (operation.op === 'delete') {
                return deleteTable({ target, externalId: operation.externalId })
            }
            return upsertTable({ target, table: operation.table })
        case 'flow':
            if (operation.op === 'delete') {
                return deleteFlow({ target, externalId: operation.externalId })
            }
            return upsertFlow({ target, flow: operation.flow })
    }
}

async function upsertFolder({ target, folder }: { target: ApplyTarget, folder: FolderSnapshot }): Promise<void> {
    await flowFolderService(target.log).upsertByExternalId({
        projectId: target.projectId,
        externalId: folder.externalId,
        displayName: folder.displayName,
        displayOrder: folder.displayOrder,
    })
}

async function upsertConnection({ target, connection }: { target: ApplyTarget, connection: ConnectionSnapshot }): Promise<void> {
    const existing = await appConnectionService(target.log).getOneWithoutValue({ projectId: target.projectId, platformId: target.platformId, externalId: connection.externalId })
    if (isNil(existing)) {
        await appConnectionService(target.log).upsert({
            projectIds: [target.projectId],
            ownerId: target.userId,
            platformId: target.platformId,
            scope: AppConnectionScope.PROJECT,
            externalId: connection.externalId,
            displayName: connection.displayName,
            pieceName: connection.pieceName,
            type: AppConnectionType.NO_AUTH,
            value: { type: AppConnectionType.NO_AUTH },
            status: AppConnectionStatus.MISSING,
        })
        return
    }
    if (existing.displayName === connection.displayName || existing.scope !== AppConnectionScope.PROJECT) {
        return
    }
    await appConnectionService(target.log).update({
        projectIds: [target.projectId],
        platformId: target.platformId,
        id: existing.id,
        scope: AppConnectionScope.PROJECT,
        request: { displayName: connection.displayName, projectIds: existing.projectIds },
    })
}

async function upsertTable({ target, table }: { target: ApplyTarget, table: TableSnapshot }): Promise<void> {
    const state = TableState.parse(table)
    const { data: existing } = await tryCatch(async () => tableService.getOneByExternalIdOrThrow({ projectId: target.projectId, externalId: state.externalId }))
    if (isNil(existing)) {
        const created = await tableService.create({
            projectId: target.projectId,
            request: { projectId: target.projectId, name: state.name, externalId: state.externalId, fields: state.fields },
        })
        await tableService.update({
            projectId: target.projectId,
            id: created.id,
            request: { folderId: created.folderId ?? null, ...automationOf({ state }) },
        })
        return
    }
    await tableService.update({
        projectId: target.projectId,
        id: existing.id,
        request: { name: state.name, folderId: existing.folderId ?? null, ...automationOf({ state }) },
    })
    await syncFields({ target, tableId: existing.id, fields: state.fields })
}

function automationOf({ state }: { state: TableState }): Pick<UpdateTableRequest, 'status' | 'trigger'> {
    return {
        ...(isNil(state.status) ? {} : { status: state.status }),
        ...(isNil(state.trigger) ? {} : { trigger: state.trigger }),
    }
}

async function syncFields({ target, tableId, fields }: { target: ApplyTarget, tableId: string, fields: FieldState[] }): Promise<void> {
    const current = await fieldService.getAll({ projectId: target.projectId, tableId })
    const wanted = new Set(fields.map((field) => field.externalId))
    for (const [position, field] of fields.entries()) {
        const match = current.find((candidate) => candidate.externalId === field.externalId)
        if (isNil(match)) {
            await fieldService.createFromState({ projectId: target.projectId, field, tableId, position })
        }
        else if (match.name !== field.name) {
            await fieldService.update({ id: match.id, projectId: target.projectId, request: { name: field.name } })
        }
    }
    for (const field of current.filter((candidate) => !wanted.has(candidate.externalId))) {
        await fieldService.delete({ id: field.id, projectId: target.projectId })
    }
}

async function deleteTable({ target, externalId }: { target: ApplyTarget, externalId: string }): Promise<void> {
    const { data: existing } = await tryCatch(async () => tableService.getOneByExternalIdOrThrow({ projectId: target.projectId, externalId }))
    if (isNil(existing)) {
        return
    }
    await tableService.delete({ projectId: target.projectId, id: existing.id })
}

async function upsertFlow({ target, flow }: { target: ApplyTarget, flow: FlowSnapshot }): Promise<void> {
    const version = ImportFlowRequest.parse({
        displayName: flow.version.displayName,
        trigger: flow.version.trigger,
        schemaVersion: flow.version.schemaVersion,
        notes: flow.version.notes,
    })
    const folderId = await folderIdFor({ target, folderExternalId: flow.folderExternalId })
    const existing = await findFlow({ target, externalId: flow.externalId })
    const flowId = isNil(existing)
        ? (await flowService(target.log).create({
            projectId: target.projectId,
            ownerId: target.userId ?? undefined,
            externalId: flow.externalId,
            request: { displayName: version.displayName, projectId: target.projectId, ...(isNil(folderId) ? {} : { folderId }) },
        })).id
        : existing.id
    const base = { id: flowId, projectId: target.projectId, platformId: target.platformId, userId: target.userId }
    await flowService(target.log).update({ ...base, operation: { type: FlowOperationType.IMPORT_FLOW, request: version } })
    if (!isNil(existing) && (existing.folderId ?? null) !== folderId) {
        await flowService(target.log).update({ ...base, operation: { type: FlowOperationType.CHANGE_FOLDER, request: { folderId } } })
    }
    await flowService(target.log).update({ ...base, operation: { type: FlowOperationType.LOCK_AND_PUBLISH, request: { status: flowStatusOf({ value: flow.status }) } } })
}

async function folderIdFor({ target, folderExternalId }: { target: ApplyTarget, folderExternalId: string | null }): Promise<string | null> {
    if (isNil(folderExternalId)) {
        return null
    }
    const folders = await flowFolderService(target.log).listAllByProject({ projectId: target.projectId })
    return folders.find((folder) => folder.externalId === folderExternalId || folder.id === folderExternalId)?.id ?? null
}

async function findFlow({ target, externalId }: { target: ApplyTarget, externalId: string }): Promise<PopulatedFlow | null> {
    const page = await flowService(target.log).list({ projectIds: [target.projectId], externalIds: [externalId], limit: 1, includeTriggerSource: false })
    return page.data[0] ?? null
}

async function deleteFlow({ target, externalId }: { target: ApplyTarget, externalId: string }): Promise<void> {
    const existing = await findFlow({ target, externalId })
    if (isNil(existing)) {
        return
    }
    await flowService(target.log).delete({ id: existing.id, projectId: target.projectId, userId: target.userId ?? undefined })
}

function flowStatusOf({ value }: { value: string }): FlowStatus {
    return Object.values(FlowStatus).find((candidate) => candidate === value) ?? FlowStatus.DISABLED
}

function applyRank({ operation }: { operation: ProjectContentOperation }): number {
    const deleting = operation.op === 'delete'
    switch (operation.kind) {
        case 'folder':
            return deleting ? 7 : 0
        case 'connection':
            return 1
        case 'table':
            return deleting ? 6 : 2
        case 'flow':
            return deleting ? 5 : 3
    }
}

function externalIdOf({ operation }: { operation: ProjectContentOperation }): string {
    switch (operation.kind) {
        case 'folder':
            return operation.op === 'delete' ? operation.externalId : operation.folder.externalId
        case 'connection':
            return operation.connection.externalId
        case 'table':
            return operation.op === 'delete' ? operation.externalId : operation.table.externalId
        case 'flow':
            return operation.op === 'delete' ? operation.externalId : operation.flow.externalId
    }
}

let approvalGateOwner: string | null = null

const APPLY_LOCK_TIMEOUT_SECONDS = 600
const EXCLUSIVE_TTL_SECONDS = 1800
const TABLE_PAGE_SIZE = 100

type ApplyTarget = {
    projectId: string
    platformId: string
    userId: string | null
    log: FastifyBaseLogger
}
