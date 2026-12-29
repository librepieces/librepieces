import { isNil } from '@activepieces/core-utils'
import { FlowStatus, PiecesFilterType, Project, ProjectPlan, ProjectType, ProjectWithLimits } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { repoFactory } from '../../../core/db/repo-factory'
import { flowRepo } from '../../../flows/flow/flow.repo'
import { projectService } from '../../../project/project-service'
import { userService } from '../../../user/user-service'
import { projectsPort } from '../../ports'
import { projectDeletion } from './project-deletion'
import { ProjectPlanEntity } from './project-plan/project-plan.entity'

const projectPlanRepo = repoFactory(ProjectPlanEntity)

export const platformProjectService = (log: FastifyBaseLogger) => ({
    async deletePersonalProjectForUser({ userId, platformId }: { userId: string, platformId: string }): Promise<void> {
        await projectDeletion(log).deletePersonalProjectsOf({ userId, platformId })
        await projectsPort.get(log).onUserRemoved({ userId, platformId })
    },

    async getWithPlanAndUsageOrThrow(projectId: string): Promise<ProjectWithLimits> {
        const project = await projectService(log).getOneOrThrow(projectId)
        return withLimits(project, log)
    },

    async listWithLimits(projects: Project[]): Promise<ProjectWithLimits[]> {
        return Promise.all(projects.map((project) => withLimits(project, log)))
    },
})

async function withLimits(project: Project, log: FastifyBaseLogger): Promise<ProjectWithLimits> {
    const { deleted: _deleted, ...rest } = project
    const [plan, analytics] = await Promise.all([getPlan(project), getAnalytics(project, log)])
    return { ...rest, plan, analytics }
}

async function getPlan(project: Project): Promise<ProjectPlan> {
    const row = await projectPlanRepo().findOneBy({ projectId: project.id })
    if (!isNil(row)) {
        return {
            id: row.id,
            created: row.created,
            updated: row.updated,
            projectId: row.projectId,
            name: row.name,
            locked: row.locked,
            pieces: row.pieces,
            piecesFilterType: Object.values(PiecesFilterType).find((t) => t === row.piecesFilterType) ?? PiecesFilterType.NONE,
            activeFlowsLimit: row.activeFlowsLimit,
        }
    }
    return {
        id: `open-source-${project.id}`,
        created: project.created,
        updated: project.updated,
        projectId: project.id,
        name: 'open-source',
        locked: false,
        pieces: [],
        piecesFilterType: PiecesFilterType.NONE,
        activeFlowsLimit: null,
    }
}

async function getAnalytics(project: Project, log: FastifyBaseLogger): Promise<ProjectWithLimits['analytics']> {
    const [totalFlows, activeFlows, lastUpdated, users] = await Promise.all([
        flowRepo().countBy({ projectId: project.id }),
        flowRepo().countBy({ projectId: project.id, status: FlowStatus.ENABLED }),
        flowRepo().findOne({ where: { projectId: project.id }, order: { updated: 'DESC' }, select: ['updated'] }),
        project.type === ProjectType.PERSONAL ? Promise.resolve(1) : userService(log).countByPlatformId(project.platformId),
    ])
    return {
        totalUsers: users,
        activeUsers: users,
        totalFlows,
        activeFlows,
        lastFlowUpdated: lastUpdated?.updated ?? null,
    }
}
