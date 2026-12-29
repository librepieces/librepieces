import { isNil } from '@activepieces/core-utils'
import { PrincipalType, ProjectWithLimitsWithPlatform } from '@activepieces/shared'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { securityAccess } from '../../../core/security/authorization/fastify-security'
import { platformService } from '../../../platform/platform.service'
import { projectService } from '../../../project/project-service'
import { projectWorkerController } from '../../../project/project-worker-controller'
import { userService } from '../../../user/user-service'
import { librePieces } from '../../plugin-host'
import { communityModules } from '../community-modules'
import { platformPieceUsageController } from '../pieces/platform-piece-module'
import { eventDestinationsController } from '../platform-webhooks/event-destinations.controller'
import { platformProjectController } from './platform-project-controller'
import { platformProjectService } from './platform-project-service'

export const platformProjectModule: FastifyPluginAsyncZod = async (app) => {
    await app.register(platformProjectController, { prefix: '/v1/projects' })
    await app.register(platformListController, { prefix: '/v1/platforms' })
    await app.register(projectWorkerController, { prefix: '/v1/worker/project' })
    await app.register(eventDestinationsController, { prefix: '/v1/event-destinations' })
    await app.register(platformPieceUsageController, { prefix: '/v1/pieces' })
    await app.register(communityModules)
    for (const routes of librePieces.routes()) {
        await app.register(routes)
    }
}

const platformListController: FastifyPluginAsyncZod = async (app) => {
    app.get('/', ListPlatformsRequest, async (req): Promise<ProjectWithLimitsWithPlatform[]> => {
        const current = await userService(req.log).getOneOrFail({ id: req.principal.id })
        const memberships = await userService(req.log).getUsersByIdentityId({ identityId: current.identityId })
        const onPlatforms = memberships.flatMap((m) => isNil(m.platformId) ? [] : [{ id: m.id, platformId: m.platformId }])
        return Promise.all(onPlatforms.map(async (membership) => {
            const [platform, user] = await Promise.all([
                platformService(req.log).getOneOrThrow(membership.platformId),
                userService(req.log).getOneOrFail({ id: membership.id }),
            ])
            const projects = await projectService(req.log).getAllForUser({
                platformId: platform.id,
                userId: user.id,
                isPrivileged: userService(req.log).isUserPrivileged(user),
            })
            return {
                platformId: platform.id,
                platformName: platform.name,
                isOwner: platform.ownerId === user.id,
                projects: await platformProjectService(req.log).listWithLimits(projects),
            }
        }))
    })
}

const ListPlatformsRequest = {
    config: {
        security: securityAccess.publicPlatform([PrincipalType.USER]),
    },
}
