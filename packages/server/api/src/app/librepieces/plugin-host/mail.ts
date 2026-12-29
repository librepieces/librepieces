import { OtpType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { domainHelper } from '../../helper/domain-helper'
import { networkUtils } from '../../helper/network-utils'
import { MailMessage as CoreMailMessage, mailerPort } from '../ports/mailer.port'
import { MailerExtensionPoint, MailMessage, PluginMailer } from '../sdk/server'
import { pluginBrand } from './brand'

let provider: { pluginId: string, mailer: PluginMailer } | null = null

export const pluginMail = {
    forPlugin({ pluginId, log }: { pluginId: string, log: FastifyBaseLogger }): MailerExtensionPoint {
        return {
            provide: (mailer) => provide({ pluginId, mailer }),
            send: async (message) => deliver({ message, log }),
            isConfigured: () => provider !== null && provider.mailer.isConfigured(),
        }
    },
}

function provide({ pluginId, mailer }: { pluginId: string, mailer: PluginMailer }): void {
    provider = { pluginId, mailer }
    mailerPort.provide((log) => ({
        isConfigured: (): boolean => mailer.isConfigured(),
        send: async (message): Promise<void> => deliver({ message: toPluginMessage(message), log }),
    }), pluginId)
}

async function deliver({ message, log }: { message: MailMessage, log: FastifyBaseLogger }): Promise<void> {
    if (provider === null || !provider.mailer.isConfigured()) {
        log.warn({ mail: { kind: message.kind } }, '[pluginHost] No mailer configured, email not sent')
        return
    }
    const brand = await pluginBrand.forMail({ platformId: message.platformId, log })
    await provider.mailer.send({ ...message, brand })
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
