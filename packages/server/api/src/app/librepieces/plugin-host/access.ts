import { ActivepiecesError, ErrorCode, isNil, Permission, ProjectRole } from '@activepieces/core-utils'
import { Principal, PrincipalType, ProjectMemberWithUser } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { projectAccessHooks } from '../../project/project-access-hooks'
import { projectService } from '../../project/project-service'
import { userService } from '../../user/user-service'
import { projectAccessEnterpriseHooks } from '../facade/projects/ee-project-access-hooks'
import { AccessPort, accessPort } from '../ports/access.port'
import { communityAccess } from '../ports/defaults/community-access'
import { AccessExtension, AccessExtensionPoint, PluginPrincipal, ProjectMemberRecord, ProjectRoleRecord } from '../sdk/server'

const owners = new Map<keyof AccessExtension, string>()
let merged: AccessExtension = {}

export const pluginAccess = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): AccessExtensionPoint {
        return {
            assertProjectPermission: async ({ principal, projectId, permission }) => {
                await assertProjectPermission({ principal, projectId, permission: permissionOf({ pluginId, value: permission }), log })
            },
            getRole: async ({ userId, projectId }) => {
                const role = await accessPort.get(log).getRole({ userId, projectId })
                return isNil(role) ? null : toRoleRecord({ role })
            },
            listPermissions: () => Object.values(Permission),
            extend: (extension) => {
                const members = ACCESS_MEMBERS.filter((member) => extension[member] !== undefined)
                for (const member of members) {
                    const owner = owners.get(member)
                    if (owner !== undefined && owner !== pluginId) {
                        throw new Error(`[pluginHost] Access member ${member} is already provided by plugin ${owner}`)
                    }
                    owners.set(member, pluginId)
                }
                merged = { ...merged, ...extension }
                install()
                log.info({ plugin: { id: pluginId, access: members } }, '[pluginHost] Plugin extends project access')
            },
        }
    },
}

async function assertProjectPermission({ principal, projectId, permission, log }: { principal: PluginPrincipal, projectId: string, permission: Permission, log: FastifyBaseLogger }): Promise<void> {
    if (principal.kind === 'engine' && !isNil(principal.projectId) && principal.projectId !== projectId) {
        throw new ActivepiecesError({
            code: ErrorCode.AUTHORIZATION,
            params: { message: 'Engine is not allowed to access this project', projectId },
        })
    }
    await accessPort.get(log).assertPrincipalAccess({ principal: toCorePrincipal({ principal, projectId }), projectId, permission })
}

function install(): void {
    const extension = merged
    accessPort.provide((log) => composeAccess({ base: communityAccess(log), extension, log }), 'librepieces-plugins')
    projectAccessHooks.set(projectAccessEnterpriseHooks)
}

function composeAccess({ base, extension, log }: { base: AccessPort, extension: AccessExtension, log: FastifyBaseLogger }): AccessPort {
    const { isEnforced, assertFlowOperation, getRole, addMember, listMembers, listMemberUserIds, getRoleByName, filterProjectIds } = extension
    const listProjectIdsWithPermission: AccessPort['listProjectIdsWithPermission'] = isNil(filterProjectIds)
        ? base.listProjectIdsWithPermission
        : async (params) => filterProjectIds({ userId: params.userId, platformId: params.platformId, projectIds: await base.listProjectIdsWithPermission(params) })
    return {
        ...base,
        isEnforced: isNil(isEnforced) ? base.isEnforced : () => isEnforced(),
        assertFlowOperation: async (params) => {
            await base.assertFlowOperation(params)
            if (isNil(assertFlowOperation) || params.principal.type !== PrincipalType.USER) {
                return
            }
            await assertFlowOperation({ userId: params.principal.id, projectId: params.projectId, operation: params.operationType })
        },
        getRole: isNil(getRole)
            ? base.getRole
            : async (params) => {
                const role = await getRole(params)
                return isNil(role) ? null : toCoreRole({ role })
            },
        listProjectIdsWithPermission,
        hasPermissionOnAnyProject: isNil(filterProjectIds)
            ? base.hasPermissionOnAnyProject
            : async (params) => (await listProjectIdsWithPermission(params)).length > 0,
        listMembers: isNil(listMembers)
            ? base.listMembers
            : async (params) => {
                const records = await listMembers(params)
                return Promise.all(records.map((record) => toCoreMember({ record, log })))
            },
        listMemberUserIds: isNil(listMemberUserIds) ? base.listMemberUserIds : async (params) => listMemberUserIds(params),
        addMember: isNil(addMember) ? base.addMember : async (params) => addMember(params),
        getRoleByName: isNil(getRoleByName)
            ? base.getRoleByName
            : async (params) => {
                const role = await getRoleByName(params)
                return isNil(role) ? null : toCoreRole({ role })
            },
    }
}

async function toCoreMember({ record, log }: { record: ProjectMemberRecord, log: FastifyBaseLogger }): Promise<ProjectMemberWithUser> {
    const [user, project] = await Promise.all([
        userService(log).getMetaInformation({ id: record.userId }),
        projectService(log).getOne(record.projectId),
    ])
    return {
        id: record.id,
        created: record.created,
        updated: record.updated,
        platformId: record.platformId,
        userId: record.userId,
        projectId: record.projectId,
        projectRoleId: record.projectRoleId,
        user,
        projectRole: toCoreRole({ role: record.projectRole }),
        project: { id: record.projectId, displayName: project?.displayName ?? '' },
    }
}

function toCoreRole({ role }: { role: ProjectRoleRecord }): ProjectRole {
    return {
        id: role.id,
        created: role.created,
        updated: role.updated,
        name: role.name,
        permissions: role.permissions,
        platformId: role.platformId,
        type: role.type,
    }
}

function toRoleRecord({ role }: { role: ProjectRole }): ProjectRoleRecord {
    return {
        id: role.id,
        name: role.name,
        permissions: role.permissions,
        platformId: role.platformId ?? null,
        type: role.type === 'CUSTOM' ? 'CUSTOM' : 'DEFAULT',
        created: isoOf({ value: role.created }),
        updated: isoOf({ value: role.updated }),
    }
}

function isoOf({ value }: { value: unknown }): string {
    return value instanceof Date ? value.toISOString() : String(value)
}

function toCorePrincipal({ principal, projectId }: { principal: PluginPrincipal, projectId: string }): Principal {
    switch (principal.kind) {
        case 'user':
            return { id: principal.userId ?? principal.id, type: PrincipalType.USER, platform: { id: principal.platformId } }
        case 'api-key':
            return { id: principal.id, type: PrincipalType.SERVICE, platform: { id: principal.platformId } }
        case 'engine':
            return { id: principal.id, type: PrincipalType.ENGINE, projectId: principal.projectId ?? projectId, platform: { id: principal.platformId } }
    }
}

function permissionOf({ pluginId, value }: { pluginId: string, value: string }): Permission {
    const permission = Object.values(Permission).find((candidate) => candidate === value)
    if (isNil(permission)) {
        throw new Error(`[pluginHost] Plugin ${pluginId} checks unknown permission ${value}`)
    }
    return permission
}

const ACCESS_MEMBERS: (keyof AccessExtension)[] = ['isEnforced', 'assertFlowOperation', 'getRole', 'addMember', 'listMembers', 'listMemberUserIds', 'getRoleByName', 'filterProjectIds']
