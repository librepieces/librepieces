import { Permission } from '@activepieces/core-utils'
import { ProjectMemberWithUser, SeekPage } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { accessPort } from '../../../ports'

export const projectMemberService = (log: FastifyBaseLogger) => ({
    getRole: (params: { userId: string, projectId: string }) => accessPort.get(log).getRole(params),

    hasPermissionOnAnyProject: (params: { userId: string, platformId: string, permission: Permission }) =>
        accessPort.get(log).hasPermissionOnAnyProject(params),

    listProjectIdsWithPermission: (params: { userId: string, platformId: string, permission: Permission }) =>
        accessPort.get(log).listProjectIdsWithPermission(params),

    async list({ platformId, projectId, limit }: ListParams): Promise<SeekPage<ProjectMemberWithUser>> {
        const data = await accessPort.get(log).listMembers({ platformId, projectId, limit })
        return { data, next: null, previous: null }
    },

    async upsert({ projectId, userId, projectRoleName }: { projectId: string, userId: string, projectRoleName: string }): Promise<void> {
        await accessPort.get(log).addMember({ projectId, userId, roleName: projectRoleName })
    },
})

type ListParams = {
    platformId: string
    projectId: string
    cursorRequest: string | null
    limit: number
    projectRoleId: string | undefined
}
