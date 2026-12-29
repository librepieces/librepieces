import { ActivepiecesError, ErrorCode, isNil, tryCatch } from '@activepieces/core-utils'
import { apDayjs, apDayjsDuration } from '@activepieces/server-utils'
import { Project, ProjectType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { IsNull } from 'typeorm'
import { flowRepo } from '../../../flows/flow/flow.repo'
import { flowService } from '../../../flows/flow/flow.service'
import { SystemJobData, SystemJobName } from '../../../helper/system-jobs/common'
import { systemJobsSchedule } from '../../../helper/system-jobs/system-job'
import { platformService } from '../../../platform/platform.service'
import { projectRepo } from '../../../project/project-repo'
import { concurrencyPools } from '../platform/concurrency-pool/concurrency-pools'

export const projectDeletion = (log: FastifyBaseLogger) => ({
    async deletePersonalProjectsOf({ userId, platformId }: { userId: string, platformId: string }): Promise<void> {
        const projects = await projectRepo().findBy({ ownerId: userId, platformId, type: ProjectType.PERSONAL, deleted: IsNull() })
        if (projects.length === 0) {
            return
        }
        const platform = await platformService(log).getOneOrThrow(platformId)
        for (const project of projects) {
            await scheduleDeletion({ project, newOwnerId: platform.ownerId, log })
        }
    },

    async scheduleProjectDeletion({ project }: { project: Project }): Promise<void> {
        await scheduleDeletion({ project, newOwnerId: project.ownerId, log })
    },

    async hardDelete({ projectId, platformId }: SystemJobData<SystemJobName.HARD_DELETE_PROJECT>): Promise<void> {
        const remainingFlows = await flowRepo().countBy({ projectId })
        if (remainingFlows > 0) {
            throw new Error(`Project ${projectId} still has ${remainingFlows} flow(s) being deleted`)
        }
        const project = await projectRepo().findOne({ where: { id: projectId, platformId }, withDeleted: true })
        if (isNil(project)) {
            return
        }
        await projectRepo().delete({ id: projectId, platformId })
        await concurrencyPools.deleteProjectPool({ platformId, projectId })
        log.info({ project: { id: projectId } }, '[projectDeletion#hardDelete] project deleted')
    },
})

async function scheduleDeletion({ project, newOwnerId, log }: { project: Project, newOwnerId: string, log: FastifyBaseLogger }): Promise<void> {
    const flows = await flowRepo().findBy({ projectId: project.id })
    for (const flow of flows) {
        await deleteFlowIfPresent({ flowId: flow.id, projectId: project.id, log })
    }
    await projectRepo().update({ id: project.id }, { ownerId: newOwnerId, deleted: apDayjs().toISOString() })
    await systemJobsSchedule(log).upsertJob({
        job: {
            name: SystemJobName.HARD_DELETE_PROJECT,
            data: { projectId: project.id, platformId: project.platformId, preDeletedFlowIds: flows.map((flow) => flow.id) },
            jobId: `hard-delete-project-${project.id}`,
        },
        schedule: {
            type: 'one-time',
            date: apDayjs().add(HARD_DELETE_DELAY_SECONDS, 'second'),
        },
        customConfig: {
            attempts: HARD_DELETE_ATTEMPTS,
            backoff: {
                type: 'exponential',
                delay: apDayjsDuration(HARD_DELETE_DELAY_SECONDS, 'second').asMilliseconds(),
            },
        },
    })
}

async function deleteFlowIfPresent({ flowId, projectId, log }: { flowId: string, projectId: string, log: FastifyBaseLogger }): Promise<void> {
    const { error } = await tryCatch(() => flowService(log).delete({ id: flowId, projectId, emitEvents: false }))
    if (error === null) {
        return
    }
    if (error instanceof ActivepiecesError && error.error.code === ErrorCode.ENTITY_NOT_FOUND) {
        log.info({ flow: { id: flowId }, project: { id: projectId } }, '[projectDeletion] flow already gone')
        return
    }
    throw error
}

const HARD_DELETE_DELAY_SECONDS = 5
const HARD_DELETE_ATTEMPTS = 10
