export function defineServerPlugin(plugin: ServerPlugin): ServerPlugin {
    return plugin
}

export const SDK_VERSION = '0.1.0'

export type ServerPlugin = {
    id: string
    register(ctx: ServerContext): void | Promise<void>
}

export type ServerContext = {
    readonly sdkVersion: string
    readonly plugin: PluginInfo
    readonly log: PluginLogger
    readonly host: HostInfo
    readonly database: PluginDatabase
    readonly secrets: PluginSecrets
    readonly http: PluginHttp
    readonly mailer: MailerExtensionPoint
    readonly events: PluginEvents
    onReady(handler: () => Promise<void>): void
}

export type PluginInfo = {
    id: string
    version: string
}

export type PluginLogger = {
    debug(message: string, data?: LogData): void
    info(message: string, data?: LogData): void
    warn(message: string, data?: LogData): void
    error(message: string, data?: LogData): void
}

export type LogData = Record<string, unknown>

export type HostInfo = {
    publicUrl(params?: { path?: string }): string
}

export type PluginDatabase = {
    query(params: SqlQuery): Promise<Row[]>
    transaction<R>(work: (tx: SqlExecutor) => Promise<R>): Promise<R>
    migrations(list: SqlMigration[]): void
}

export type SqlExecutor = {
    query(params: SqlQuery): Promise<Row[]>
}

export type SqlQuery = {
    sql: string
    params?: SqlValue[]
}

export type SqlValue = string | number | boolean | null

export type Row = Record<string, unknown>

export type SqlMigration = {
    id: string
    up: string
}

export type PluginSecrets = {
    encrypt(plain: string): Promise<string>
    decrypt(sealed: string): Promise<string>
}

export type PluginHttp = {
    route(route: PluginRoute): void
}

export type PluginRoute = {
    method: 'GET' | 'POST' | 'DELETE'
    path: string
    access: RouteAccess
    handler(request: PluginRequest): Promise<PluginResponse>
}

export type RouteAccess = 'platform-admin' | 'platform-user' | 'public'

export type PluginRequest = {
    params: Record<string, string>
    query: Record<string, string | undefined>
    body: unknown
    principal: PluginPrincipal | null
}

export type PluginPrincipal = {
    userId: string
    platformId: string
}

export type PluginResponse = {
    status?: number
    body?: unknown
}

export type MailerExtensionPoint = {
    provide(mailer: PluginMailer): void
}

export type PluginMailer = {
    isConfigured(): boolean
    send(message: MailMessage): Promise<void>
}

export type MailRecipient = {
    email: string
    firstName: string | null
}

export type MailMessage =
    | { kind: 'email-verification', platformId: string | null, to: MailRecipient, link: string }
    | { kind: 'password-reset', platformId: string | null, to: MailRecipient, link: string }
    | { kind: 'login-code', platformId: string | null, to: MailRecipient, code: string }
    | { kind: 'email-change-code', platformId: string | null, to: MailRecipient, code: string }
    | { kind: 'invitation', platformId: string, to: MailRecipient, link: string, projectId: string | null }
    | { kind: 'project-member-added', platformId: string, to: MailRecipient, projectId: string | null, link: string }
    | { kind: 'platform-deleted', platformId: string, to: MailRecipient, purgeDate: string }

export type PluginEvents = {
    on<E extends keyof HostEvents>(event: E, handler: (payload: HostEvents[E]) => Promise<void>): void
}

export type HostEvents = {
    'flow-run.failed': {
        projectId: string
        flowId: string
        flowVersionId: string
        flowRunId: string
        failedStep: { name: string, displayName: string, message: string | null }
        created: string
    }
    'platform.deletion-requested': {
        platformId: string
    }
}
