import { ActivepiecesError, ErrorCode, isNil, Permission, ProjectRole, RoleType } from '@activepieces/core-utils'
import { DefaultProjectRole, PlatformRole, Principal, PrincipalType, Project, ProjectType, rolePermissions } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { In } from 'typeorm'
import { repoFactory } from '../../../core/db/repo-factory'
import { projectService } from '../../../project/project-service'
import { userService } from '../../../user/user-service'
import { ProjectMemberEntity } from '../../facade/projects/project-members/project-member.entity'
import { ProjectRoleEntity } from '../../facade/projects/project-role/project-role.entity'
import type { AccessPort } from '../access.port'

// Same ids as database/seeds/role-seed.ts: the built-in roles every install has.
const BUILT_IN_ROLE_IDS: Record<DefaultProjectRole, string> = {
    [DefaultProjectRole.ADMIN]: '461ueYHzMykyk5dIL8HzQ',
    [DefaultProjectRole.EDITOR]: 'sjWe85TwaFYxyhn2AgOha',
    [DefaultProjectRole.VIEWER]: 'aJVBSSJ3YqZ7r1laFjM0a',
}

const EPOCH = new Date(0).toISOString()

const PLATFORM_ROLE_GRANTS: Partial<Record<PlatformRole, DefaultProjectRole>> = {
    [PlatformRole.ADMIN]: DefaultProjectRole.ADMIN,
    [PlatformRole.OPERATOR]: DefaultProjectRole.EDITOR,
}

function builtInRole(name: DefaultProjectRole): ProjectRole {
    return {
        id: BUILT_IN_ROLE_IDS[name],
        created: EPOCH,
        updated: EPOCH,
        name,
        permissions: rolePermissions[name],
        platformId: null,
        type: RoleType.DEFAULT,
    }
}

const BUILT_IN_ROLES = Object.values(DefaultProjectRole).map(builtInRole)

const projectMemberRepo = repoFactory(ProjectMemberEntity)
const projectRoleRepo = repoFactory(ProjectRoleEntity)


function deny(message: string, projectId: string): never {
    throw new ActivepiecesError({
        code: ErrorCode.AUTHORIZATION,
        params: { message, projectId },
    })
}

/**
 * Community behaviour, as the core's project list (applyProjectsAccessFilters):
 * platform admins act as Admin and operators as Editor everywhere, a personal project belongs
 * to its owner, a team project is reachable through its project_member row and role.
 */
export const communityAccess = (log: FastifyBaseLogger): AccessPort => ({
    isEnforced: () => false,

    async assertPrincipalAccess({ principal, projectId, permission }) {
        if (principal.type === PrincipalType.WORKER) {
            return
        }
        if (typeof projectId !== 'string' || projectId.length === 0) {
            throw new ActivepiecesError({
                code: ErrorCode.AUTHORIZATION,
                params: { message: 'Invalid project id' },
            })
        }
        const platformId = platformIdOf(principal)
        if (isNil(platformId)) {
            deny('Principal has no platform', projectId)
        }
        const project = await projectService(log).getOne(projectId)
        if (isNil(project) || project.platformId !== platformId) {
            deny('Principal is not allowed to access this project', projectId)
        }
        if (principal.type === PrincipalType.USER) {
            const role = await resolveRole({ userId: principal.id, project, log })
            if (isNil(role)) {
                deny('User is not allowed to access this project', projectId)
            }
            if (!isNil(permission) && !role.permissions.includes(permission)) {
                deny('User role does not allow this action', projectId)
            }
        }
    },

    async assertFlowOperation() {
        return
    },

    async getRole({ userId, projectId }) {
        const project = await projectService(log).getOne(projectId)
        if (isNil(project)) {
            return null
        }
        return resolveRole({ userId, project, log })
    },

    listProjectIdsWithPermission: (params) => listProjectIdsWithPermission({ ...params, log }),

    async hasPermissionOnAnyProject(params) {
        const projectIds = await listProjectIdsWithPermission({ ...params, log })
        return projectIds.length > 0
    },

    listMembers: async () => [],
    listMemberUserIds: async () => [],
    addMember: async () => undefined,

    getRoleByName: async ({ name }) => BUILT_IN_ROLES.find((role) => role.name === name) ?? null,
    getRoleById: async ({ id }) => findRoleById(id),
    listRolesByIds: async ({ ids }) => listRolesByIds({ ids }),
})

async function listProjectIdsWithPermission({ userId, platformId, permission, log }: { userId: string, platformId: string, permission: Permission, log: FastifyBaseLogger }): Promise<string[]> {
    const user = await userService(log).getOneOrFail({ id: userId })
    const projects = await projectService(log).getAllForUser({
        platformId,
        userId,
        isPrivileged: userService(log).isUserPrivileged(user),
    })
    const roles = await Promise.all(projects.map((project) => resolveRole({ userId, project, log })))
    return projects
        .filter((_project, index) => roles[index]?.permissions.includes(permission) ?? false)
        .map((project) => project.id)
}

async function resolveRole({ userId, project, log }: { userId: string, project: Project, log: FastifyBaseLogger }): Promise<ProjectRole | null> {
    const user = await userService(log).getOneOrFail({ id: userId })
    if (project.platformId !== user.platformId) {
        return null
    }
    if (project.type === ProjectType.PERSONAL && project.ownerId === userId) {
        return builtInRole(DefaultProjectRole.ADMIN)
    }
    const platformRoleGrant = PLATFORM_ROLE_GRANTS[user.platformRole]
    if (!isNil(platformRoleGrant)) {
        return builtInRole(platformRoleGrant)
    }
    if (project.type === ProjectType.PERSONAL) {
        return null
    }
    const member = await projectMemberRepo().findOneBy({ userId, projectId: project.id })
    if (isNil(member)) {
        return null
    }
    return findRoleById(member.projectRoleId)
}

async function findRoleById(id: string): Promise<ProjectRole | null> {
    const builtIn = BUILT_IN_ROLES.find((role) => role.id === id)
    if (!isNil(builtIn)) {
        return builtIn
    }
    return projectRoleRepo().findOneBy({ id })
}

async function listRolesByIds({ ids }: { ids: string[] }): Promise<ProjectRole[]> {
    const builtIn = BUILT_IN_ROLES.filter((role) => ids.includes(role.id))
    const customIds = ids.filter((id) => !builtIn.some((role) => role.id === id))
    if (customIds.length === 0) {
        return builtIn
    }
    const custom = await projectRoleRepo().findBy({ id: In(customIds) })
    return [...builtIn, ...custom]
}

function platformIdOf(principal: Principal): string | null {
    return 'platform' in principal && !isNil(principal.platform) ? principal.platform.id : null
}
