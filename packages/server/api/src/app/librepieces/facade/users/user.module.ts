import { ActivepiecesError, ApId, ErrorCode } from '@activepieces/core-utils'
import { PrincipalType, UpdateMeResponse, UpdateMyNameRequestBody } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { userIdentityService } from '../../../authentication/user-identity/user-identity-service'
import { securityAccess } from '../../../core/security/authorization/fastify-security'
import { userService } from '../../../user/user-service'

export const userModule: FastifyPluginAsyncZod = async (app) => {
    await app.register(userController, { prefix: '/v1/users' })
}

const userController: FastifyPluginAsyncZod = async (app) => {
    app.get('/me', MeRequest, async (req) => {
        return userService(req.log).getMetaInformation({ id: req.principal.id })
    })

    app.post('/me', MeRequest, async () => {
        throw new ActivepiecesError({
            code: ErrorCode.FEATURE_DISABLED,
            params: { message: 'Uploading a profile picture is not available' },
        })
    })

    app.post('/me/name', UpdateNameRequest, async (req) => {
        const identityId = await getIdentityId({ userId: req.principal.id, log: req.log })
        await userIdentityService(req.log).updateNames({ id: identityId, firstName: req.body.firstName, lastName: req.body.lastName })
        return getMe({ identityId, log: req.log })
    })

    app.delete('/me/profile-picture', MeRequest, async (req) => {
        const identityId = await getIdentityId({ userId: req.principal.id, log: req.log })
        await userIdentityService(req.log).update(identityId, { imageUrl: null })
        return { success: true }
    })

    app.get('/:id', GetUserRequest, async (req) => {
        return userService(req.log).getOneByIdAndPlatformIdOrThrow({ id: req.params.id, platformId: req.principal.platform.id })
    })
}

async function getIdentityId({ userId, log }: { userId: string, log: FastifyBaseLogger }): Promise<string> {
    const user = await userService(log).getOneOrFail({ id: userId })
    return user.identityId
}

async function getMe({ identityId, log }: { identityId: string, log: FastifyBaseLogger }): Promise<UpdateMeResponse> {
    const info = await userIdentityService(log).getBasicInformation(identityId)
    return { ...info, imageUrl: info.imageUrl ?? null }
}

const MeRequest = {
    config: {
        security: securityAccess.publicPlatform([PrincipalType.USER]),
    },
}

const UpdateNameRequest = {
    config: {
        security: securityAccess.publicPlatform([PrincipalType.USER]),
    },
    schema: {
        body: UpdateMyNameRequestBody,
    },
}

const GetUserRequest = {
    config: {
        security: securityAccess.publicPlatform([PrincipalType.USER]),
    },
    schema: {
        params: z.object({ id: ApId }),
    },
}
