import { definePort } from './port'

/**
 * Project rules beyond the core's single-project behaviour:
 * team projects, personal projects and how many a platform may have.
 *
 * Community default: no limit on project creation; removing a user leaves
 * their projects in place.
 */
export type ProjectsPort = {
    /** Throws ActivepiecesError when the platform may not create another project. */
    assertCanCreateProject(params: { platformId: string }): Promise<void>

    /** Called before a user is removed from a platform. */
    onUserRemoved(params: { userId: string, platformId: string }): Promise<void>
}

export const projectsPort = definePort<ProjectsPort>('projects', () => ({
    assertCanCreateProject: async () => undefined,
    onUserRemoved: async () => undefined,
}))
