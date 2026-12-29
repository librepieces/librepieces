import { isNil, tryCatch } from '@activepieces/core-utils'
import { OtpType, PasswordType, UserIdentity } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { turnstile } from '../../authentication/lib/turnstile'
import { otpService } from '../../authentication/otp/otp-service'
import { userIdentityService } from '../../authentication/user-identity/user-identity-service'
import { system } from '../../helper/system/system'
import { AppSystemProp } from '../../helper/system/system-props'
import { userService } from '../../user/user-service'
import { LocalAuthnCodePurpose, LocalAuthnExtensionPoint, LocalIdentity, pluginError, PluginRequest } from '../sdk/server'

export const pluginLocalAuthn = {
    forPlugin({ log }: { log: FastifyBaseLogger }): LocalAuthnExtensionPoint {
        return {
            assertCaptcha: async ({ token, request }) => turnstile.assertSolved({ token: token ?? undefined, remoteIp: clientIp({ request }), log }),
            findIdentity: async ({ identityId }) => findIdentity({ identityId, log }),
            redeemCode: async ({ identityId, purpose, code }) => otpService(log).confirm({ identityId, type: OTP_TYPES[purpose], value: code }),
            isValidPassword: ({ password }) => PasswordType.safeParse(password).success,
            setPassword: async ({ identityId, newPassword }) => setPassword({ identityId, newPassword, log }),
            markEmailVerified: async ({ identityId }) => markEmailVerified({ identityId, log }),
        }
    },
}

async function findIdentity({ identityId, log }: { identityId: string, log: FastifyBaseLogger }): Promise<LocalIdentity | null> {
    const { data: identity } = await tryCatch(async () => userIdentityService(log).getOneOrFail({ id: identityId }))
    if (isNil(identity)) {
        return null
    }
    return toLocalIdentity({ identity, log })
}

async function findIdentityOrThrow({ identityId, log }: { identityId: string, log: FastifyBaseLogger }): Promise<LocalIdentity> {
    const identity = await findIdentity({ identityId, log })
    if (isNil(identity)) {
        throw pluginError({ status: 404, code: 'ENTITY_NOT_FOUND', params: { entityType: 'UserIdentity', entityId: identityId } })
    }
    return identity
}

async function setPassword({ identityId, newPassword, log }: { identityId: string, newPassword: string, log: FastifyBaseLogger }): Promise<LocalIdentity> {
    if (!PasswordType.safeParse(newPassword).success) {
        throw pluginError({ status: 400, code: 'VALIDATION', message: 'invalid password' })
    }
    await findIdentityOrThrow({ identityId, log })
    await userIdentityService(log).updatePassword({ id: identityId, newPassword })
    await otpService(log).invalidateAllForIdentity({ identityId })
    log.info({ identity: { id: identityId } }, '[pluginHost] Local password replaced')
    return findIdentityOrThrow({ identityId, log })
}

async function markEmailVerified({ identityId, log }: { identityId: string, log: FastifyBaseLogger }): Promise<LocalIdentity> {
    const current = await findIdentityOrThrow({ identityId, log })
    if (current.verified) {
        return current
    }
    const { error } = await tryCatch(async () => userIdentityService(log).verify(identityId))
    const after = await findIdentityOrThrow({ identityId, log })
    if (!isNil(error) && !after.verified) {
        throw error
    }
    return after
}

async function toLocalIdentity({ identity, log }: { identity: UserIdentity, log: FastifyBaseLogger }): Promise<LocalIdentity> {
    const users = await userService(log).getUsersByIdentityId({ identityId: identity.id })
    return {
        id: identity.id,
        created: identity.created,
        updated: identity.updated,
        email: identity.email,
        firstName: identity.firstName,
        lastName: identity.lastName,
        verified: identity.verified,
        provider: identity.provider,
        trackEvents: identity.trackEvents,
        newsLetter: identity.newsLetter,
        imageUrl: identity.imageUrl ?? null,
        users: users.flatMap((user) => isNil(user.platformId) ? [] : [{ userId: user.id, platformId: user.platformId }]),
    }
}

function clientIp({ request }: { request: PluginRequest }): string {
    const header = system.get(AppSystemProp.CLIENT_REAL_IP_HEADER)
    if (isNil(header)) {
        return request.ip
    }
    return request.headers[header.toLowerCase()] ?? request.ip
}

const OTP_TYPES: Record<LocalAuthnCodePurpose, OtpType> = {
    'password-reset': OtpType.PASSWORD_RESET,
    'email-verification': OtpType.EMAIL_VERIFICATION,
}
