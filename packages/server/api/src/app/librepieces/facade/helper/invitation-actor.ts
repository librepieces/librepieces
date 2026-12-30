import { isNil } from '@activepieces/core-utils'
import { UserInvitation } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { userIdentityService } from '../../../authentication/user-identity/user-identity-service'
import { userService } from '../../../user/user-service'

export const invitationActor = {
    async acceptingUserId({ invitation, log }: { invitation: UserInvitation, log: FastifyBaseLogger }): Promise<string | null> {
        const identity = await userIdentityService(log).getIdentityByEmail(invitation.email)
        if (isNil(identity)) {
            return null
        }
        const user = await userService(log).getOneByIdentityAndPlatform({ identityId: identity.id, platformId: invitation.platformId })
        return user?.id ?? null
    },
}
