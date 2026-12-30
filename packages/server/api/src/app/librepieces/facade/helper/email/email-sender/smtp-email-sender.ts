import { FastifyBaseLogger } from 'fastify'
import { mailerPort } from '../../../../ports'

export const smtpEmailSender = (log: FastifyBaseLogger) => ({
    isSmtpConfigured: (): boolean => mailerPort.get(log).isConfigured(),
})
