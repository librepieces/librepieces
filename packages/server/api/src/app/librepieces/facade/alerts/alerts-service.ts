import { FailedStep } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { lifecyclePort } from '../../ports'

export const alertsService = (log: FastifyBaseLogger) => ({
    async sendAlertOnRunFinish({ issueToAlert, flowRunId, failedStep }: SendAlertParams): Promise<void> {
        await lifecyclePort.emit('flow-run.failed', { ...issueToAlert, flowRunId, failedStep }, log)
    },
})

type SendAlertParams = {
    issueToAlert: { projectId: string, flowVersionId: string, flowId: string, created: string }
    flowRunId: string
    failedStep: FailedStep
}
