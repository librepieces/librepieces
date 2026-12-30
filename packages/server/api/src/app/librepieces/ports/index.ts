import { accessPort } from './access.port'
import { auditPort } from './audit.port'
import { credentialsPort } from './credentials.port'
import { identityPort } from './identity.port'
import { mailerPort } from './mailer.port'
import { piecesPort } from './pieces.port'
import { planPort } from './plan.port'
import { concurrencyPort, embedPort, platformTemplatesPort } from './platform-features.port'
import { projectsPort } from './projects.port'

export * from './access.port'
export * from './audit.port'
export * from './credentials.port'
export * from './identity.port'
export * from './lifecycle.port'
export * from './mailer.port'
export * from './pieces.port'
export * from './plan.port'
export * from './platform-features.port'
export * from './port'
export * from './projects.port'

/** Bump MAJOR when a port changes incompatibly, MINOR when a member is added. */
export const PORTS_VERSION = '0.2.0'

/** Every single-provider port, by name. The lifecycle port (multi-listener) is separate. */
export const ports = {
    access: accessPort,
    audit: auditPort,
    credentials: credentialsPort,
    identity: identityPort,
    mailer: mailerPort,
    pieces: piecesPort,
    plan: planPort,
    embed: embedPort,
    platformTemplates: platformTemplatesPort,
    concurrency: concurrencyPort,
    projects: projectsPort,
}

export type PortMap = { [K in keyof typeof ports]: ReturnType<(typeof ports)[K]['get']> }
