import { Project } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { projectService } from '../../../project/project-service'
import { userService } from '../../../user/user-service'

export const agentHelpers = {
    async getUserProjects({ platformId, userId, log }: { platformId: string, userId: string, log: FastifyBaseLogger }): Promise<Project[]> {
        const user = await userService(log).getOneOrFail({ id: userId })
        return projectService(log).getAllForUser({ platformId, userId, isPrivileged: userService(log).isUserPrivileged(user) })
    },
    async handLockToRedelivery(_params: { conversationId: string, runId: string }): Promise<void> {
        return
    },
    async recoverAllStaleStreamingConversations(_params: { log: FastifyBaseLogger }): Promise<void> {
        return
    },
}
