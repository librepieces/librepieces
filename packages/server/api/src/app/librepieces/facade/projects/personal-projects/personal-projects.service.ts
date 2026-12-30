import { apId, isNil } from '@activepieces/core-utils'
import { apDayjs } from '@activepieces/server-utils'
import { PersonalProjectsSummary, ProjectType } from '@activepieces/shared'
import { FastifyBaseLogger } from 'fastify'
import { databaseConnection } from '../../../../database/database-connection'
import { distributedLock } from '../../../../database/redis-connections'
import { SystemJobData, SystemJobName } from '../../../../helper/system-jobs/common'
import { systemJobsSchedule } from '../../../../helper/system-jobs/system-job'
import { platformService } from '../../../../platform/platform.service'
import { projectService } from '../../../../project/project-service'

export const personalProjectsService = (log: FastifyBaseLogger) => ({
    async summary({ platformId }: { platformId: string }): Promise<PersonalProjectsSummary> {
        const rows: { personalProjectCount: number, membersWithoutPersonalProject: number }[] = await databaseConnection().query(SUMMARY_SQL, [platformId, ProjectType.PERSONAL])
        return {
            personalProjectCount: Number(rows[0]?.personalProjectCount ?? 0),
            membersWithoutPersonalProject: Number(rows[0]?.membersWithoutPersonalProject ?? 0),
        }
    },
    async createMissing({ platformId }: { platformId: string }): Promise<void> {
        await platformService(log).update({ id: platformId, autoCreatePersonalProjects: true })
        const runId = apId()
        await systemJobsSchedule(log).upsertJob({
            job: {
                name: SystemJobName.CREATE_MISSING_PERSONAL_PROJECTS,
                data: { platformId, runId },
                jobId: `${SystemJobName.CREATE_MISSING_PERSONAL_PROJECTS}-${platformId}-${runId}`,
            },
            schedule: { type: 'one-time', date: apDayjs() },
        })
    },
    async createMissingHandler(data: SystemJobData<SystemJobName.CREATE_MISSING_PERSONAL_PROJECTS>): Promise<void> {
        await distributedLock(log).runExclusive({
            key: `create_missing_personal_projects_${data.platformId}`,
            timeoutInSeconds: LOCK_TIMEOUT_SECONDS,
            fn: () => createMissingAfter({ platformId: data.platformId, afterUserId: data.afterUserId ?? '', onlyUserIds: data.onlyUserIds ?? null, log }),
        })
    },
})

async function createMissingAfter({ platformId, afterUserId, onlyUserIds, log }: CreateMissingAfterParams): Promise<void> {
    const users: { id: string, firstName: string | null }[] = await databaseConnection().query(MISSING_USERS_SQL, [platformId, afterUserId, onlyUserIds, ProjectType.PERSONAL, BATCH_SIZE])
    for (const user of users) {
        await projectService(log).create({
            displayName: `${user.firstName ?? ''}'s Project`,
            ownerId: user.id,
            platformId,
            type: ProjectType.PERSONAL,
        })
    }
    const last = users[users.length - 1]
    if (isNil(last) || users.length < BATCH_SIZE) {
        log.info({ platform: { id: platformId } }, '[personalProjectsService] Created the missing personal projects')
        return
    }
    await createMissingAfter({ platformId, afterUserId: last.id, onlyUserIds, log })
}

const BATCH_SIZE = 100
const LOCK_TIMEOUT_SECONDS = 600
const WITHOUT_PERSONAL_PROJECT = `NOT EXISTS (
    SELECT 1 FROM "project" p
    WHERE p."ownerId" = u."id" AND p."platformId" = u."platformId" AND p."type" = $2 AND p."deleted" IS NULL
)`
const SUMMARY_SQL = `SELECT
    (SELECT count(*)::int FROM "project" p WHERE p."platformId" = $1 AND p."type" = $2 AND p."deleted" IS NULL) AS "personalProjectCount",
    (SELECT count(*)::int FROM "user" u WHERE u."platformId" = $1 AND ${WITHOUT_PERSONAL_PROJECT}) AS "membersWithoutPersonalProject"`
const MISSING_USERS_SQL = `SELECT u."id", ui."firstName"
    FROM "user" u
    LEFT JOIN "user_identity" ui ON ui."id" = u."identityId"
    WHERE u."platformId" = $1
    AND u."id" > $2
    AND ($3::varchar[] IS NULL OR u."id" = ANY($3::varchar[]))
    AND NOT EXISTS (
        SELECT 1 FROM "project" p
        WHERE p."ownerId" = u."id" AND p."platformId" = u."platformId" AND p."type" = $4 AND p."deleted" IS NULL
    )
    ORDER BY u."id"
    LIMIT $5`

type CreateMissingAfterParams = {
    platformId: string
    afterUserId: string
    onlyUserIds: string[] | null
    log: FastifyBaseLogger
}
