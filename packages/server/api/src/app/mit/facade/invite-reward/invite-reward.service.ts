import { FastifyBaseLogger } from 'fastify'
import { InvitedUserJoinedParams } from '../../../user-invitations/user-invitation-hooks'

export const inviteRewardService = (_log: FastifyBaseLogger) => ({
    async grantOnJoin(_params: InvitedUserJoinedParams): Promise<void> {
        return
    },
})
