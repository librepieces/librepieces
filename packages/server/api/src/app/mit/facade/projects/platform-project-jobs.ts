import { FastifyBaseLogger } from 'fastify'
import { SystemJobData, SystemJobName } from '../../../helper/system-jobs/common'
import { projectDeletion } from './project-deletion'

export const platformProjectBackgroundJobs = (log: FastifyBaseLogger) => ({
    async hardDeleteProjectHandler(data: SystemJobData<SystemJobName.HARD_DELETE_PROJECT>): Promise<void> {
        await projectDeletion(log).hardDelete(data)
    },
})
