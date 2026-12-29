import { OtpType, UserIdentity, UserInvitation } from '@activepieces/shared'
import { definePort } from './port'

/**
 * Transactional email. One `send` with a tagged message instead of one method
 * per email: a new kind of email upstream adds a union member, not a new method.
 *
 * Community default: not configured. The core already handles that case
 * (for example it returns the invitation link instead of emailing it).
 */
export type MailMessage =
    | { kind: 'otp', platformId: string | null, userIdentity: UserIdentity, otp: string, type: OtpType }
    | { kind: 'invitation', userInvitation: UserInvitation, invitationLink: string }
    | { kind: 'project-member-added', userInvitation: UserInvitation }
    | { kind: 'platform-deleted', platformId: string, email: string, purgeDate: string }

export type MailerPort = {
    isConfigured(): boolean
    send(message: MailMessage): Promise<void>
}

export const mailerPort = definePort<MailerPort>('mailer', (log) => ({
    isConfigured: () => false,
    send: async (message) => {
        log.warn({ mail: { kind: message.kind } }, '[mailerPort] No mailer plugin installed, email not sent')
    },
}))
