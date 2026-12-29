import { PersonalProjectsSummary, PrincipalType } from '@activepieces/shared'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { securityAccess } from '../../../../core/security/authorization/fastify-security'
import { platformMustHaveFeatureEnabled } from '../../authentication/ee-authorization'
import { personalProjectsService } from './personal-projects.service'

export const personalProjectsModule: FastifyPluginAsyncZod = async (app) => {
    await app.register(personalProjectsController, { prefix: '/v1/personal-projects' })
}

const personalProjectsController: FastifyPluginAsyncZod = async (app) => {
    app.addHook('preHandler', platformMustHaveFeatureEnabled((platform) => platform.plan.projectRolesEnabled))
    app.get('/summary', SummaryRequest, async (request) => {
        return personalProjectsService(request.log).summary({ platformId: request.principal.platform.id })
    })
    app.post('/create-missing', CreateMissingRequest, async (request, reply) => {
        await personalProjectsService(request.log).createMissing({ platformId: request.principal.platform.id })
        return reply.status(StatusCodes.ACCEPTED).send()
    })
}

const SummaryRequest = {
    config: {
        security: securityAccess.platformAdminOnly([PrincipalType.USER, PrincipalType.SERVICE]),
    },
    schema: {
        tags: ['personal-projects'],
        description: 'Count the personal projects and the members who do not have one.',
        response: { [StatusCodes.OK]: PersonalProjectsSummary },
    },
}

const CreateMissingRequest = {
    config: {
        security: securityAccess.platformAdminOnly([PrincipalType.USER, PrincipalType.SERVICE]),
    },
    schema: {
        tags: ['personal-projects'],
        description: 'Turn on personal projects and create one for every member who does not have one.',
    },
}
