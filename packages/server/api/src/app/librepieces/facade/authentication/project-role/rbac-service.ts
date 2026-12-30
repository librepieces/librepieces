import { Permission } from '@activepieces/core-utils'
import { FlowOperationType, Principal } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { accessPort } from '../../../ports'

export const rbacService = (log: FastifyBaseLogger) => ({
    async assertPrinicpalAccessToProject({ principal, permission, projectId }: AssertAccessParams): Promise<void> {
        await accessPort.get(log).assertPrincipalAccess({ principal, projectId, permission })
    },
    async assertUserHasPermissionToFlow({ principal, operationType, projectId }: AssertFlowParams): Promise<void> {
        await accessPort.get(log).assertFlowOperation({ principal, projectId, operationType })
    },
})

type AssertAccessParams = {
    principal: Principal
    permission: Permission | undefined
    projectId: string
}

type AssertFlowParams = {
    principal: Principal
    operationType: FlowOperationType
    projectId: string
}
