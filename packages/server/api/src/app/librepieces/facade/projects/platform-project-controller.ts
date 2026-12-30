import { ActivepiecesError, ApId, ErrorCode, isNil, Permission, SeekPage } from '@activepieces/core-utils'
import { CreatePlatformProjectRequest, ListProjectRequestForPlatformQueryParams, PrincipalType, ProjectType, ProjectWithLimits, UpdateProjectPlatformRequest } from '@activepieces/shared'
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
import { platformProjectService } from './platform-project-service'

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
        const created = await platformProjectService(req.log).getWithPlanAndUsageOrThrow(project.id)
        return reply.status(StatusCodes.CREATED).send(created)
    })

    app.post('/:id', UpdateProjectRequest, async (req) => {
        const project = await projectService(req.log).getOneOrThrow(req.params.id)
        const { plan: _plan, globalConnectionExternalIds: _globalConnectionExternalIds, displayName, icon, isDefault, ...common } = req.body
        if (project.type === ProjectType.TEAM) {
            await projectService(req.log).update(project.id, { type: ProjectType.TEAM, displayName, icon, isDefault, ...common })
        }
        else {
            await projectService(req.log).update(project.id, { type: ProjectType.PERSONAL, ...common })
        }
        return platformProjectService(req.log).getWithPlanAndUsageOrThrow(project.id)
    })

    app.delete('/:id', DeleteProjectRequest, async () => {
        throw new ActivepiecesError({
            code: ErrorCode.FEATURE_DISABLED,
            params: { message: 'Deleting projects is not available' },
        })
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
