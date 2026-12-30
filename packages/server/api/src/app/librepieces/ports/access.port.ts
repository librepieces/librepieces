import { Permission, ProjectRole } from '@activepieces/core-utils'
import { FlowOperationType, Principal, ProjectMemberWithUser } from '@activepieces/shared'
import { communityAccess } from './defaults/community-access'
import { definePort } from './port'

/**
 * Who can do what inside a project: roles, members and permission checks.
 *
 * Community default: the core's membership model. Platform admins act as Admin, operators as Editor,
 * personal projects belong to their owner, team projects go through project_member
 * and its role. No member management, isEnforced() stays false (as upstream CE).
 */
export type AccessPort = {
    /** True when per-project roles are enforced. When false, the core skips role checks. */
    isEnforced(): boolean

    /** Throws ActivepiecesError(AUTHORIZATION) when the principal lacks the permission. */
    assertPrincipalAccess(params: { principal: Principal, projectId: string, permission: Permission | undefined }): Promise<void>

    /** Throws when the principal may not run this flow operation. */
    assertFlowOperation(params: { principal: Principal, projectId: string, operationType: FlowOperationType }): Promise<void>

    /** The user's role in the project, or null when the user has no access. */
    getRole(params: { userId: string, projectId: string }): Promise<ProjectRole | null>

    listProjectIdsWithPermission(params: { userId: string, platformId: string, permission: Permission }): Promise<string[]>

    hasPermissionOnAnyProject(params: { userId: string, platformId: string, permission: Permission }): Promise<boolean>

    listMembers(params: { platformId: string, projectId: string, limit: number }): Promise<ProjectMemberWithUser[]>

    /** User ids that are explicit members of the project (platform admins excluded). */
    listMemberUserIds(params: { platformId: string, projectId: string }): Promise<string[]>

    addMember(params: { projectId: string, userId: string, roleName: string }): Promise<void>

    /** Roles a platform may assign (built-in roles plus the platform's custom ones). */
    getRoleByName(params: { platformId: string, name: string }): Promise<ProjectRole | null>
    getRoleById(params: { id: string }): Promise<ProjectRole | null>
    listRolesByIds(params: { ids: string[] }): Promise<ProjectRole[]>
}

export const accessPort = definePort<AccessPort>('access', communityAccess)
