import { ActivepiecesError, ErrorCode, isNil } from '@activepieces/core-utils'
import { PlatformRole, PlatformWithoutSensitiveData, PrincipalType, ProjectType } from '@activepieces/shared'
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { platformService } from '../../../platform/platform.service'
import { projectService } from '../../../project/project-service'
import { userService } from '../../../user/user-service'

// Generic route guards, written for the MIT fork. They only use core services.

type Guard = (this: FastifyInstance, request: FastifyRequest, reply: FastifyReply) => Promise<void>

type PlatformWithPlan = Omit<PlatformWithoutSensitiveData, 'usage'>

export function platformMustHaveFeatureEnabled(isEnabled: (platform: PlatformWithPlan) => boolean): Guard {
    return async (request) => {
        const platform = await platformService(request.log).getOneWithPlanOrThrow(request.principal.platform.id)
        if (!isEnabled(platform)) {
            throw new ActivepiecesError({
                code: ErrorCode.FEATURE_DISABLED,
                params: { message: 'This feature is not enabled for the platform' },
            })
        }
    }
}

export const platformMustBeOwnedByCurrentUser: Guard = async (request) => {
    await assertPlatformAdmin(request)
}

export const platformToEditMustBeOwnedByCurrentUser: Guard = async (request) => {
    const params = request.params as { id?: string } | undefined
    if (!isNil(params?.id) && params.id !== request.principal.platform.id) {
        throw forbidden('Platform does not belong to the current principal')
    }
    await assertPlatformAdmin(request)
}

export const projectMustBeTeamType: Guard = async (request) => {
    const projectId = request.projectId ?? (request.body as { projectId?: string } | undefined)?.projectId
    if (isNil(projectId)) {
        return
    }
    const project = await projectService(request.log).getOne(projectId)
    if (isNil(project) || project.type !== ProjectType.TEAM) {
        throw new ActivepiecesError({
            code: ErrorCode.VALIDATION,
            params: { message: 'This action is only available for team projects' },
        })
    }
}

async function assertPlatformAdmin(request: FastifyRequest): Promise<void> {
    const { principal } = request
    if (principal.type === PrincipalType.SERVICE) {
        return
    }
    if (principal.type !== PrincipalType.USER) {
        throw forbidden('Only users can manage the platform')
    }
    const user = await userService(request.log).getOneOrFail({ id: principal.id })
    if (user.platformId !== principal.platform.id || user.platformRole !== PlatformRole.ADMIN) {
        throw forbidden('User is not an admin of the platform')
    }
}

function forbidden(message: string): ActivepiecesError {
    return new ActivepiecesError({
        code: ErrorCode.AUTHORIZATION,
        params: { message },
    })
}
