import { ActivepiecesError, ErrorCode, isNil, ProjectRole } from '@activepieces/core-utils'
import { repoFactory } from '../../../../core/db/repo-factory'
import { system } from '../../../../helper/system/system'
import { accessPort } from '../../../ports'
import { ProjectMemberEntity } from '../project-members/project-member.entity'
import { ProjectRoleEntity } from './project-role.entity'

// Tables created by the MIT migrations; entities generated from that schema.
export const projectMemberRepo = repoFactory(ProjectMemberEntity)
export const projectRoleRepo = repoFactory(ProjectRoleEntity)

export const projectRoleService = {
    async getOneOrThrow({ name, platformId }: { name: string, platformId: string }): Promise<ProjectRole> {
        const role = await accessPort.get(system.globalLogger()).getRoleByName({ name, platformId })
        return orNotFound(role, name)
    },
    async getOneOrThrowById({ id }: { id: string }): Promise<ProjectRole> {
        const role = await accessPort.get(system.globalLogger()).getRoleById({ id })
        return orNotFound(role, id)
    },
}

function orNotFound(role: ProjectRole | null, entityId: string): ProjectRole {
    if (isNil(role)) {
        throw new ActivepiecesError({
            code: ErrorCode.ENTITY_NOT_FOUND,
            params: { entityType: 'project_role', entityId },
        })
    }
    return role
}
