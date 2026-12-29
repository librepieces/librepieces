import { FastifyBaseLogger } from 'fastify'
import { defaultTheme } from '../../../flags/theme'
import { ResumePageTheme } from '../../../waitpoints/resume-page-hooks'

export const appearanceHelper = {
    async getTheme(_params: { platformId: string | null, log: FastifyBaseLogger }): Promise<ResumePageTheme> {
        return defaultTheme
    },
}
