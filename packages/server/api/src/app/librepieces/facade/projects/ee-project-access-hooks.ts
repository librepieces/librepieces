import { Project } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { ProjectAccessHooks } from '../../../project/project-access-hooks'
import { accessPort } from '../../ports'

export const projectAccessEnterpriseHooks = (log: FastifyBaseLogger): ProjectAccessHooks => ({
    async filterByPermission({ projects, userId, platformId, permission, isPrivileged }): Promise<Project[]> {
        if (isPrivileged) {
            return projects
        }
        const allowed = await accessPort.get(log).listProjectIdsWithPermission({ userId, platformId, permission })
        return projects.filter((p) => allowed.includes(p.id))
    },
})
