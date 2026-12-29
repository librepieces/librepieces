import { ActivepiecesError, ApId, ErrorCode, isNil, Permission, SeekPage } from '@activepieces/core-utils'
import { CreatePlatformProjectRequest, ListProjectRequestForPlatformQueryParams, PlatformRole, PrincipalType, ProjectType, ProjectWithLimits, UpdateProjectPlatformRequest } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { z } from 'zod'
import { ProjectResourceType } from '../../../core/security/authorization/common'
import { securityAccess } from '../../../core/security/authorization/fastify-security'
import { platformService } from '../../../platform/platform.service'
import { projectService } from '../../../project/project-service'
import { userService } from '../../../user/user-service'
import { projectsPort } from '../../ports'
import { concurrencyPools } from '../platform/concurrency-pool/concurrency-pools'
import { platformProjectService } from './platform-project-service'
import { projectDeletion } from './project-deletion'

export const platformProjectController: FastifyPluginAsyncZod = async (app) => {
    app.get('/', ListProjectsRequest, async (req): Promise<SeekPage<ProjectWithLimits>> => {
        const user = await userService(req.log).getOneOrFail({ id: req.principal.id })
        const projects = await projectService(req.log).getAllForUser({
            platformId: req.principal.platform.id,
            userId: user.id,
            isPrivileged: userService(req.log).isUserPrivileged(user),
            displayName: req.query.displayName,
        })
        const filtered = projects
            .filter((p) => req.query.externalId === undefined || p.externalId === req.query.externalId)
            .filter((p) => req.query.types === undefined || req.query.types.includes(p.type))
        return {
            data: await platformProjectService(req.log).listWithLimits(filtered),
            next: null,
            previous: null,
        }
    })

    app.post('/', CreateProjectRequest, async (req, reply) => {
        const platformId = req.principal.platform.id
        await assertMaximumNumberOfProjectsReachedByEdition(platformId, req.log)
        const project = await projectService(req.log).create({
            ownerId: req.principal.id,
            displayName: req.body.displayName,
            type: ProjectType.TEAM,
            platformId,
            externalId: req.body.externalId ?? undefined,
            metadata: req.body.metadata ?? undefined,
            maxConcurrentJobs: req.body.maxConcurrentJobs ?? undefined,
            sensitive: req.body.sensitive,
            pieceSetId: req.body.pieceSetId,
            callPostCreateHooks: true,
            postCreateContext: { alertReceiverEmail: req.body.alertReceiverEmail },
        })
        await concurrencyPools.applyProjectLimit({ platformId, projectId: project.id, maxConcurrentJobs: req.body.maxConcurrentJobs })
        const created = await platformProjectService(req.log).getWithPlanAndUsageOrThrow(project.id)
        return reply.status(StatusCodes.CREATED).send(created)
    })

    app.post('/:id', UpdateProjectRequest, async (req) => {
        const project = await projectService(req.log).getOneOrThrow(req.params.id)
        const { plan, globalConnectionExternalIds: _globalConnectionExternalIds, displayName, icon, isDefault, ...common } = req.body
        const concurrencyChanged = common.maxConcurrentJobs !== undefined && common.maxConcurrentJobs !== (project.maxConcurrentJobs ?? null)
        const poolOutOfSync = !isNil(common.maxConcurrentJobs) && isNil(project.poolId)
        if (!isNil(plan) || concurrencyChanged) {
            await assertPlatformAdmin({ userId: req.principal.id, log: req.log })
        }
        if (project.type === ProjectType.TEAM) {
            await projectService(req.log).update(project.id, { type: ProjectType.TEAM, displayName, icon, isDefault, ...common })
        }
        else {
            await projectService(req.log).update(project.id, { type: ProjectType.PERSONAL, ...common })
        }
        if (!isNil(plan)) {
            await platformProjectService(req.log).upsertPlan({ projectId: project.id, plan })
        }
        if (concurrencyChanged || poolOutOfSync) {
            await concurrencyPools.applyProjectLimit({ platformId: project.platformId, projectId: project.id, maxConcurrentJobs: common.maxConcurrentJobs })
        }
        return platformProjectService(req.log).getWithPlanAndUsageOrThrow(project.id)
    })

    app.delete('/:id', DeleteProjectRequest, async (req, reply) => {
        const project = await projectService(req.log).getOne(req.params.id)
        if (isNil(project) || project.platformId !== req.principal.platform.id) {
            throw new ActivepiecesError({
                code: ErrorCode.ENTITY_NOT_FOUND,
                params: { entityType: 'project', entityId: req.params.id },
            })
        }
        if (project.type === ProjectType.PERSONAL && project.ownerId === req.principal.id) {
            throw new ActivepiecesError({
                code: ErrorCode.VALIDATION,
                params: { message: 'You cannot delete your own personal project' },
            })
        }
        if (project.isDefault) {
            throw new ActivepiecesError({
                code: ErrorCode.VALIDATION,
                params: { message: DEFAULT_PROJECT_DELETE_MESSAGE },
            })
        }
        await projectDeletion(req.log).scheduleProjectDeletion({ project })
        return reply.status(StatusCodes.NO_CONTENT).send()
    })
}

export async function assertMaximumNumberOfProjectsReachedByEdition(platformId: string, log: FastifyBaseLogger): Promise<void> {
    const { plan } = await platformService(log).getOneWithPlanOrThrow(platformId)
    if (!isNil(plan.billedTeamProjectsLimit)) {
        const teamProjects = await projectService(log).countByPlatformIdAndType(platformId, ProjectType.TEAM)
        if (teamProjects >= plan.billedTeamProjectsLimit) {
            throw new ActivepiecesError({
                code: ErrorCode.FEATURE_DISABLED,
                params: { message: 'The team project limit of this plan is reached' },
            })
        }
    }
    await projectsPort.get(log).assertCanCreateProject({ platformId })
}

async function assertPlatformAdmin({ userId, log }: { userId: string, log: FastifyBaseLogger }): Promise<void> {
    const user = await userService(log).getOneOrFail({ id: userId })
    if (user.platformRole !== PlatformRole.ADMIN) {
        throw new ActivepiecesError({
            code: ErrorCode.AUTHORIZATION,
            params: { message: 'Only platform admins can change project limits' },
        })
    }
}

const DEFAULT_PROJECT_DELETE_MESSAGE = 'Remove this project from default projects before deleting it'

const ListProjectsRequest = {
    config: {
        security: securityAccess.publicPlatform([PrincipalType.USER]),
    },
    schema: {
        querystring: ListProjectRequestForPlatformQueryParams,
    },
}

const CreateProjectRequest = {
    config: {
        security: securityAccess.platformAdminOnly([PrincipalType.USER]),
    },
    schema: {
        body: CreatePlatformProjectRequest,
    },
}

const UpdateProjectRequest = {
    config: {
        security: securityAccess.project([PrincipalType.USER], Permission.WRITE_PROJECT, {
            type: ProjectResourceType.PARAM,
            paramKey: 'id',
        }),
    },
    schema: {
        params: z.object({ id: ApId }),
        body: UpdateProjectPlatformRequest,
    },
}

const DeleteProjectRequest = {
    config: {
        security: securityAccess.platformAdminOnly([PrincipalType.USER]),
    },
    schema: {
        params: z.object({ id: ApId }),
    },
}
