import { OtpType, UserIdentity, UserInvitation } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { mailerPort } from '../../../ports'

export const emailService = (log: FastifyBaseLogger) => ({
    async sendOtp(params: { platformId: string | null, userIdentity: UserIdentity, otp: string, type: OtpType }): Promise<void> {
        await mailerPort.get(log).send({ kind: 'otp', ...params })
    },
    async sendInvitation(params: { userInvitation: UserInvitation, invitationLink: string }): Promise<void> {
        await mailerPort.get(log).send({ kind: 'invitation', ...params })
    },
    async sendProjectMemberAdded(params: { userInvitation: UserInvitation }): Promise<void> {
        await mailerPort.get(log).send({ kind: 'project-member-added', ...params })
    },
    async sendPlatformDeleted(params: { platformId: string, email: string, purgeDate: string }): Promise<void> {
        await mailerPort.get(log).send({ kind: 'platform-deleted', ...params })
    },
})
