import { ActivepiecesError, ErrorCode, isNil, Permission, ProjectRole } from '@activepieces/core-utils'
import { FlowOperationType, Principal, PrincipalType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { system } from '../../../../helper/system/system'
import { accessPort } from '../../../ports'

/**
 * Global preHandler. Project-scoped routes are already checked by the core's
 * authorization middleware, which reaches the access port through rbacService,
 * so nothing more is needed here.
 */
export async function rbacMiddleware(): Promise<void> {
    return
}

export function editionRequiresRbac(): boolean {
    return accessPort.get(system.globalLogger()).isEnforced()
}

export async function assertUserHasPermissionToFlow(principal: Principal, projectId: string, operationType: FlowOperationType, log: FastifyBaseLogger): Promise<void> {
    await accessPort.get(log).assertFlowOperation({ principal, projectId, operationType })
}

/** Throws ActivepiecesError(AUTHORIZATION) when the user has no role in the project. */
export async function getPrincipalRoleOrThrow(userId: string, projectId: string, log: FastifyBaseLogger): Promise<ProjectRole> {
    const role = await accessPort.get(log).getRole({ userId, projectId })
    if (isNil(role)) {
        throw new ActivepiecesError({
            code: ErrorCode.AUTHORIZATION,
            params: { message: 'User has no role in this project', projectId },
        })
    }
    return role
}

export async function assertRoleHasPermission(principal: Principal, projectId: string, permission: Permission, log: FastifyBaseLogger): Promise<void> {
    if (principal.type !== PrincipalType.USER) {
        return
    }
    await accessPort.get(log).assertPrincipalAccess({ principal, projectId, permission })
}

