import { ActivepiecesError, apId, ErrorCode, isNil, spreadIfDefined, tryCatch } from '@activepieces/core-utils'
import { cryptoUtils } from '@activepieces/server-utils'
import { PlatformRole, Project, ProjectType, UserIdentityProvider, UserStatus, UserWithMetaInformation } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { IsNull } from 'typeorm'
import { authenticationUtils } from '../../authentication/authentication-utils'
import { userIdentityService } from '../../authentication/user-identity/user-identity-service'
import { repoFactory } from '../../core/db/repo-factory'
import { transaction } from '../../core/db/transaction'
import { platformRepo, platformService } from '../../platform/platform.service'
import { projectService } from '../../project/project-service'
import { projectRepo } from '../../project/project-repo'
import { userHooks } from '../../user/user-hooks'
import { mapToUserWithMetaInformation, userRepo, userService } from '../../user/user-service'
import { PieceSetEntity } from '../facade/pieces/piece-set/piece-set.entity'
import { concurrencyPools } from '../facade/platform/concurrency-pool/concurrency-pools'
import { projectDeletion } from '../facade/projects/project-deletion'
import { projectMemberRepo, projectRoleRepo } from '../facade/projects/project-role/project-role.service'
import { DirectoryProject, DirectoryUser, PlatformRoleName, PluginDirectory, UpsertDirectoryProject, UpsertDirectoryUser } from '../sdk/server'

const pieceSetRepo = repoFactory(PieceSetEntity)

export const pluginDirectory = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): PluginDirectory {
        const child = log.child({ plugin: { id: pluginId } })
        return {
            findUser: async (params) => findUser({ ...params, log: child }),
            listUsers: async (params) => listUsers(params),
            upsertUser: async (params) => upsertUser({ params, log: child }),
            updateUser: async (params) => updateUser({ ...params, log: child }),
            findProject: async (params) => findProject(params),
            upsertProject: async (params) => upsertProject({ params, log: child }),
            deleteProject: async ({ projectId }) => deleteProject({ projectId, log: child }),
            setMember: async (params) => setMember(params),
            listMembers: async ({ projectId }) => listMembers({ projectId }),
            issueSession: async ({ userId, platformId, projectId }) => authenticationUtils(child).getProjectAndToken({ userId, platformId, projectId }),
            addAllowedEmbedOrigins: async (params) => addAllowedEmbedOrigins(params),
        }
    },
}

async function findUser({ platformId, id, externalId, email, log }: FindUserParams): Promise<DirectoryUser | null> {
    if (!isNil(id)) {
        const user = await userRepo().findOneBy({ id, platformId })
        return isNil(user) ? null : toDirectoryUser({ user: await userService(log).getMetaInformation({ id: user.id }) })
    }
    if (!isNil(externalId)) {
        const user = await userRepo().findOneBy({ externalId, platformId })
        return isNil(user) ? null : toDirectoryUser({ user: await userService(log).getMetaInformation({ id: user.id }) })
    }
    if (!isNil(email)) {
        const identity = await userIdentityService(log).getIdentityByEmail(email)
        if (isNil(identity)) {
            return null
        }
        const user = await userService(log).getOneByIdentityAndPlatform({ identityId: identity.id, platformId })
        return isNil(user) ? null : toDirectoryUser({ user: await userService(log).getMetaInformation({ id: user.id }) })
    }
    return null
}

async function listUsers({ platformId, offset, limit, email, externalId }: ListUsersParams): Promise<{ total: number, items: DirectoryUser[] }> {
    const [users, total] = await userRepo().findAndCount({
        where: {
            platformId,
            ...spreadIfDefined('externalId', externalId),
            ...(isNil(email) ? {} : { identity: { email: email.toLowerCase().trim() } }),
        },
        relations: { identity: true },
        order: { created: 'ASC', id: 'ASC' },
        skip: Math.max(0, offset),
        take: Math.max(0, limit),
    })
    const items = users
        .map((user) => mapToUserWithMetaInformation(user))
        .filter((user): user is UserWithMetaInformation => !isNil(user))
        .map((user) => toDirectoryUser({ user }))
    return { total, items }
}

async function upsertUser({ params, log }: { params: UpsertDirectoryUser, log: FastifyBaseLogger }): Promise<DirectoryUser> {
    const existing = await findExistingUserId({ params, log })
    if (!isNil(existing)) {
        return refreshUser({ userId: existing, params, log })
    }
    const { data: created, error } = await tryCatch(() => createUser({ params, log }))
    if (error !== null) {
        const raced = await findExistingUserId({ params, log })
        if (isNil(raced)) {
            throw error
        }
        return refreshUser({ userId: raced, params, log })
    }
    return toDirectoryUser({ user: await userService(log).getMetaInformation({ id: created }) })
}

async function findExistingUserId({ params, log }: { params: UpsertDirectoryUser, log: FastifyBaseLogger }): Promise<string | null> {
    if (!isNil(params.externalId)) {
        const byExternalId = await userRepo().findOneBy({ externalId: params.externalId, platformId: params.platformId })
        if (!isNil(byExternalId)) {
            return byExternalId.id
        }
    }
    const identity = await userIdentityService(log).getIdentityByEmail(params.email)
    if (isNil(identity)) {
        return null
    }
    const user = await userService(log).getOneByIdentityAndPlatform({ identityId: identity.id, platformId: params.platformId })
    return user?.id ?? null
}

async function createUser({ params, log }: { params: UpsertDirectoryUser, log: FastifyBaseLogger }): Promise<string> {
    const existingIdentity = await userIdentityService(log).getIdentityByEmail(params.email)
    const identity = existingIdentity ?? await userIdentityService(log).create({
        email: params.email,
        password: await cryptoUtils.generateRandomPassword(),
        firstName: params.firstName,
        lastName: params.lastName,
        trackEvents: false,
        newsLetter: false,
        provider: toIdentityProvider({ provider: params.provider }),
        verified: true,
    })
    const platformRole = toPlatformRole({ role: params.platformRole ?? 'MEMBER' })
    return transaction(async (entityManager) => {
        const user = await userService(log).create({
            identityId: identity.id,
            platformId: params.platformId,
            platformRole,
            ...spreadIfDefined('externalId', params.externalId ?? undefined),
            entityManager,
        })
        await userHooks.get(log).postCreate({ user, email: identity.email, platformId: params.platformId, defaultProjectIds: [], platformRoleAssigned: true, entityManager })
        return user.id
    })
}

async function refreshUser({ userId, params, log }: { userId: string, params: UpsertDirectoryUser, log: FastifyBaseLogger }): Promise<DirectoryUser> {
    const current = await userService(log).getMetaInformation({ id: userId })
    const externalId = params.externalId ?? undefined
    const platformRole = isNil(params.platformRole) ? undefined : toPlatformRole({ role: params.platformRole })
    const externalIdChanged = !isNil(externalId) && externalId !== current.externalId
    const roleChanged = !isNil(platformRole) && platformRole !== current.platformRole
    if (externalIdChanged || roleChanged) {
        await userService(log).update({
            id: userId,
            platformId: params.platformId,
            ...spreadIfDefined('externalId', externalIdChanged ? externalId : undefined),
            ...spreadIfDefined('platformRole', roleChanged ? platformRole : undefined),
        })
    }
    if (current.firstName !== params.firstName || current.lastName !== params.lastName) {
        const user = await userService(log).getOneOrFail({ id: userId })
        await userIdentityService(log).updateNames({ id: user.identityId, firstName: params.firstName, lastName: params.lastName })
    }
    return toDirectoryUser({ user: await userService(log).getMetaInformation({ id: userId }) })
}

async function updateUser({ userId, firstName, lastName, platformRole, active, externalId, log }: UpdateUserParams): Promise<DirectoryUser> {
    const user = await userService(log).getOrThrow({ id: userId })
    if (isNil(user.platformId)) {
        throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'user', entityId: userId } })
    }
    const status = isNil(active) ? undefined : active ? UserStatus.ACTIVE : UserStatus.INACTIVE
    const role = isNil(platformRole) ? undefined : toPlatformRole({ role: platformRole })
    if (!isNil(status) || !isNil(role)) {
        await userService(log).update({
            id: userId,
            platformId: user.platformId,
            ...spreadIfDefined('status', status),
            ...spreadIfDefined('platformRole', role),
        })
    }
    if (externalId !== undefined && externalId !== (user.externalId ?? null)) {
        await userRepo().update({ id: userId, platformId: user.platformId }, { externalId })
    }
    if (!isNil(firstName) || !isNil(lastName)) {
        const identity = await userIdentityService(log).getOneOrFail({ id: user.identityId })
        await userIdentityService(log).updateNames({ id: identity.id, firstName: firstName ?? identity.firstName, lastName: lastName ?? identity.lastName })
    }
    return toDirectoryUser({ user: await userService(log).getMetaInformation({ id: userId }) })
}

async function findProject({ platformId, id, externalId }: FindProjectParams): Promise<DirectoryProject | null> {
    if (!isNil(id)) {
        return toDirectoryProjectOrNull({ project: await projectRepo().findOneBy({ id, platformId }) })
    }
    if (!isNil(externalId)) {
        return toDirectoryProjectOrNull({ project: await projectRepo().findOneBy({ externalId, platformId }) })
    }
    return null
}

async function upsertProject({ params, log }: { params: UpsertDirectoryProject, log: FastifyBaseLogger }): Promise<DirectoryProject> {
    const pieceSetId = await resolvePieceSetId({ platformId: params.platformId, key: params.pieceSetKey })
    const existing = await projectRepo().findOneBy({ externalId: params.externalId, platformId: params.platformId })
    const project = existing ?? await createProject({ params, pieceSetId, log })
    const renamed = project.type === ProjectType.TEAM && project.displayName !== params.displayName
    if (!isNil(existing) && (renamed || pieceSetId !== undefined)) {
        await projectRepo().update({ id: project.id, platformId: params.platformId }, {
            ...(renamed ? { displayName: params.displayName } : {}),
            ...(pieceSetId !== undefined ? { pieceSetId } : {}),
        })
    }
    if (params.concurrencyPool === null) {
        await concurrencyPools.clearProjectPool({ projectId: project.id })
    }
    if (!isNil(params.concurrencyPool)) {
        await concurrencyPools.assignProjectToPool({ platformId: params.platformId, projectId: project.id, key: params.concurrencyPool.key, limit: params.concurrencyPool.limit })
    }
    return toDirectoryProject({ project: await projectService(log).getOneOrThrow(project.id) })
}

async function createProject({ params, pieceSetId, log }: { params: UpsertDirectoryProject, pieceSetId: string | null | undefined, log: FastifyBaseLogger }): Promise<Project> {
    const ownerId = params.ownerId ?? (await platformService(log).getOneOrThrow(params.platformId)).ownerId
    const { data, error } = await tryCatch(() => projectService(log).create({
        ownerId,
        displayName: params.displayName,
        type: ProjectType.TEAM,
        platformId: params.platformId,
        externalId: params.externalId,
        ...spreadIfDefined('pieceSetId', pieceSetId ?? undefined),
    }))
    if (error === null) {
        return data
    }
    const raced = await projectRepo().findOneBy({ externalId: params.externalId, platformId: params.platformId })
    if (isNil(raced)) {
        throw error
    }
    return raced
}

async function resolvePieceSetId({ platformId, key }: { platformId: string, key: string | null | undefined }): Promise<string | null | undefined> {
    if (key === undefined) {
        return undefined
    }
    if (key === null) {
        return null
    }
    const pieceSet = await pieceSetRepo().findOneBy({ platformId, key })
    if (isNil(pieceSet)) {
        throw new ActivepiecesError({ code: ErrorCode.VALIDATION, params: { message: `Piece set with key ${key} not found` } })
    }
    return pieceSet.id
}

async function deleteProject({ projectId, log }: { projectId: string, log: FastifyBaseLogger }): Promise<void> {
    const project = await projectService(log).getOne(projectId)
    if (isNil(project)) {
        return
    }
    await projectDeletion(log).scheduleProjectDeletion({ project })
}

async function setMember({ projectId, userId, roleName }: { projectId: string, userId: string, roleName: string | null }): Promise<void> {
    const project = await projectRepo().findOneBy({ id: projectId })
    if (isNil(project)) {
        throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'project', entityId: projectId } })
    }
    const platformId = project.platformId
    if (isNil(roleName)) {
        await projectMemberRepo().delete({ projectId, userId, platformId })
        return
    }
    const user = await userRepo().findOneBy({ id: userId, platformId })
    if (isNil(user)) {
        throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'user', entityId: userId } })
    }
    const projectRoleId = await resolveRoleId({ platformId, roleName })
    const existing = await projectMemberRepo().findOneBy({ projectId, userId, platformId })
    if (!isNil(existing)) {
        if (existing.projectRoleId !== projectRoleId) {
            await projectMemberRepo().update({ id: existing.id, platformId }, { projectRoleId })
        }
        return
    }
    await projectMemberRepo().upsert({ id: apId(), projectId, userId, platformId, projectRoleId }, { conflictPaths: ['projectId', 'userId', 'platformId'], skipUpdateIfNoValuesChanged: true })
}

async function resolveRoleId({ platformId, roleName }: { platformId: string, roleName: string }): Promise<string> {
    const roles = await projectRoleRepo().find({ where: [{ platformId }, { platformId: IsNull() }] })
    const exact = roles.find((role) => role.name === roleName && role.platformId === platformId) ?? roles.find((role) => role.name === roleName)
    const role = exact ?? roles.find((candidate) => candidate.name.toLowerCase() === roleName.toLowerCase())
    if (isNil(role)) {
        throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'project_role', entityId: roleName } })
    }
    return role.id
}

async function listMembers({ projectId }: { projectId: string }): Promise<{ userId: string, roleName: string }[]> {
    const members = await projectMemberRepo().findBy({ projectId })
    if (members.length === 0) {
        return []
    }
    const roles = await projectRoleRepo().findBy(members.map((member) => ({ id: member.projectRoleId })))
    const roleNames = new Map(roles.map((role) => [role.id, role.name]))
    return members.flatMap((member) => {
        const roleName = roleNames.get(member.projectRoleId)
        return isNil(roleName) ? [] : [{ userId: member.userId, roleName }]
    })
}

async function addAllowedEmbedOrigins({ platformId, origins }: { platformId: string, origins: string[] }): Promise<string[]> {
    return transaction(async (entityManager) => {
        const platform = await platformRepo(entityManager).findOne({ where: { id: platformId }, lock: { mode: 'pessimistic_write' } })
        if (isNil(platform)) {
            throw new ActivepiecesError({ code: ErrorCode.ENTITY_NOT_FOUND, params: { entityType: 'platform', entityId: platformId } })
        }
        const merged = Array.from(new Set([...(platform.allowedEmbedOrigins ?? []), ...origins]))
        await platformRepo(entityManager).update({ id: platformId }, { allowedEmbedOrigins: merged })
        return merged
    })
}

function toDirectoryUser({ user }: { user: UserWithMetaInformation }): DirectoryUser {
    return {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        externalId: user.externalId ?? null,
        active: user.status === UserStatus.ACTIVE,
        platformRole: toPlatformRoleName({ role: user.platformRole }),
        imageUrl: user.imageUrl ?? null,
        created: toIso({ value: user.created }),
        updated: toIso({ value: user.updated }),
    }
}

function toDirectoryProjectOrNull({ project }: { project: Project | null }): DirectoryProject | null {
    return isNil(project) ? null : toDirectoryProject({ project })
}

function toDirectoryProject({ project }: { project: Project }): DirectoryProject {
    return {
        id: project.id,
        platformId: project.platformId,
        externalId: project.externalId ?? null,
        displayName: project.displayName,
    }
}

function toIso({ value }: { value: string | Date }): string {
    return typeof value === 'string' ? value : value.toISOString()
}

function toPlatformRoleName({ role }: { role: PlatformRole }): PlatformRoleName {
    switch (role) {
        case PlatformRole.ADMIN:
            return 'ADMIN'
        case PlatformRole.OPERATOR:
            return 'OPERATOR'
        case PlatformRole.MEMBER:
            return 'MEMBER'
    }
}

function toPlatformRole({ role }: { role: PlatformRoleName }): PlatformRole {
    switch (role) {
        case 'ADMIN':
            return PlatformRole.ADMIN
        case 'OPERATOR':
            return PlatformRole.OPERATOR
        case 'MEMBER':
            return PlatformRole.MEMBER
    }
}

function toIdentityProvider({ provider }: { provider: UpsertDirectoryUser['provider'] }): UserIdentityProvider {
    switch (provider) {
        case 'EMAIL':
            return UserIdentityProvider.EMAIL
        case 'GOOGLE':
            return UserIdentityProvider.GOOGLE
        case 'SAML':
            return UserIdentityProvider.SAML
        case 'JWT':
            return UserIdentityProvider.JWT
    }
}

type FindUserParams = {
    platformId: string
    id?: string
    externalId?: string
    email?: string
    log: FastifyBaseLogger
}

type ListUsersParams = {
    platformId: string
    offset: number
    limit: number
    email?: string
    externalId?: string
}

type UpdateUserParams = {
    userId: string
    firstName?: string
    lastName?: string
    platformRole?: PlatformRoleName
    active?: boolean
    externalId?: string | null
    log: FastifyBaseLogger
}

type FindProjectParams = {
    platformId: string
    id?: string
    externalId?: string
}
