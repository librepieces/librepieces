import { OtpType } from '@activepieces/shared'
import { domainHelper } from '../../helper/domain-helper'
import { networkUtils } from '../../helper/network-utils'
import { MailMessage as CoreMailMessage, mailerPort } from '../ports/mailer.port'
import { MailMessage, PluginMailer } from '../sdk/server'

export const pluginMail = {
    provide({ pluginId, mailer }: { pluginId: string, mailer: PluginMailer }): void {
        mailerPort.provide(() => ({
            isConfigured: (): boolean => mailer.isConfigured(),
            send: async (message): Promise<void> => mailer.send(toPluginMessage(message)),
        }), pluginId)
    },
}

function toPluginMessage(message: CoreMailMessage): MailMessage {
    switch (message.kind) {
        case 'otp':
            return otpMessage(message)
        case 'invitation':
            return {
                kind: 'invitation',
                platformId: message.userInvitation.platformId,
                to: { email: message.userInvitation.email, firstName: null },
                link: message.invitationLink,
                projectId: message.userInvitation.projectId ?? null,
            }
        case 'project-member-added': {
            const projectId = message.userInvitation.projectId ?? null
            return {
                kind: 'project-member-added',
                platformId: message.userInvitation.platformId,
                to: { email: message.userInvitation.email, firstName: null },
                projectId,
                link: publicLink({ path: projectId === null ? '/' : `/projects/${projectId}` }),
            }
        }
        case 'platform-deleted':
            return {
                kind: 'platform-deleted',
                platformId: message.platformId,
                to: { email: message.email, firstName: null },
                purgeDate: message.purgeDate,
            }
    }
}

function otpMessage(message: Extract<CoreMailMessage, { kind: 'otp' }>): MailMessage {
    const to = { email: message.userIdentity.email, firstName: message.userIdentity.firstName }
    const query = new URLSearchParams({ otpcode: message.otp, identityId: message.userIdentity.id }).toString()
    switch (message.type) {
        case OtpType.EMAIL_VERIFICATION:
            return { kind: 'email-verification', platformId: message.platformId, to, link: publicLink({ path: `/verify-email?${query}` }) }
        case OtpType.PASSWORD_RESET:
            return { kind: 'password-reset', platformId: message.platformId, to, link: publicLink({ path: `/reset-password?${query}` }) }
        case OtpType.EMAIL_LOGIN:
            return { kind: 'login-code', platformId: message.platformId, to, code: message.otp }
        case OtpType.EMAIL_CHANGE:
            return { kind: 'email-change-code', platformId: message.platformId, to, code: message.otp }
    }
}

function publicLink({ path }: { path: string }): string {
    return networkUtils.combineUrl(domainHelper.getConfiguredPublicUrl(), path)
}
