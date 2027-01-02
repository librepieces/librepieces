export function defineServerPlugin(plugin: ServerPlugin): ServerPlugin {
    return plugin
}

export function pluginError(params: PluginErrorParams): PluginError {
    const error = new Error(params.message ?? params.code)
    return Object.assign(error, {
        name: PLUGIN_ERROR_NAME,
        status: params.status,
        code: params.code,
        params: params.params ?? {},
    })
}

export function isPluginError(value: unknown): value is PluginError {
    return value instanceof Error && value.name === PLUGIN_ERROR_NAME && 'status' in value && 'code' in value
}

export const SDK_VERSION = '0.7.0'

export const PLUGIN_ERROR_NAME = 'LibrePiecesPluginError'

export type ServerPlugin = {
    id: string
    register(ctx: ServerContext): void | Promise<void>
}

export type ServerContext = {
    readonly sdkVersion: string
    readonly plugin: PluginInfo
    readonly log: PluginLogger
    readonly host: HostInfo
    readonly ids: PluginIds
    readonly database: PluginDatabase
    readonly secrets: PluginSecrets
    readonly cache: PluginCache
    readonly outbound: PluginOutbound
    readonly http: PluginHttp
    readonly jobs: PluginJobs
    readonly events: PluginEvents
    readonly mailer: MailerExtensionPoint
    readonly plan: PlanExtensionPoint
    readonly flags: FlagsExtensionPoint
    readonly access: AccessExtensionPoint
    readonly identity: IdentityExtensionPoint
    readonly auth: AuthExtensionPoint
    readonly directory: PluginDirectory
    readonly credentials: CredentialsExtensionPoint
    readonly pieces: PiecesExtensionPoint
    readonly templates: TemplatesExtensionPoint
    readonly files: PluginFiles
    readonly projects: PluginProjects
    readonly agents: AgentsExtensionPoint
    readonly connections: PluginConnections
    readonly oauth2: OAuth2ExtensionPoint
    readonly usage: UsageExtensionPoint
    readonly localAuthn: LocalAuthnExtensionPoint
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
    frontendUrl(params?: { path?: string }): string
    env(params: { name: string }): string | undefined
}

export type PluginIds = {
    newId(): string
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

export type SqlValue = string | number | boolean | null | string[]

export type Row = Record<string, unknown>

export type SqlMigration = {
    id: string
    up: string
}

export type PluginSecrets = {
    encrypt(plain: string): Promise<string>
    decrypt(sealed: string): Promise<string>
}

export type PluginCache = {
    get(params: { key: string }): Promise<string | null>
    set(params: { key: string, value: string, ttlSeconds: number }): Promise<void>
    delete(params: { key: string }): Promise<void>
    deletePrefix(params: { prefix: string }): Promise<void>
}

export type PluginOutbound = {
    request(params: OutboundRequest): Promise<OutboundResponse>
}

export type OutboundRequest = {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    url: string
    headers?: Record<string, string>
    json?: unknown
    form?: Record<string, string>
    text?: string
    timeoutMs?: number
}

export type OutboundResponse = {
    status: number
    headers: Record<string, string>
    text: string
    json(): unknown
}

export type PluginHttp = {
    route(route: PluginRoute): void
    websocket(route: PluginSocketRoute): void
}

export type PluginSocketRoute = {
    path: string
    access: SocketAccess
    principals?: SocketPrincipalKind[]
    maxMessageBytes?: number
    handler(params: { socket: PluginSocket, request: PluginSocketRequest }): void | Promise<void>
}

export type SocketAccess = 'platform-admin' | 'platform-user' | SocketProjectAccess

export type SocketProjectAccess = {
    project: {
        permission?: string
        from: { query: string } | { param: string }
    }
}

export type SocketPrincipalKind = 'user' | 'api-key'

export type PluginSocketRequest = {
    params: Record<string, string>
    query: Record<string, string>
    headers: Record<string, string | undefined>
    ip: string
    principal: PluginPrincipal
}

export type PluginSocket = {
    send(data: string | Uint8Array): Promise<void>
    close(params?: { code?: number, reason?: string }): void
    onMessage(handler: (message: PluginSocketMessage) => void): void
    onClose(handler: (event: { code: number, reason: string }) => void): void
    pause(): void
    resume(): void
    bufferedAmount(): number
    isOpen(): boolean
}

export type PluginSocketMessage =
    | { kind: 'text', text: string }
    | { kind: 'binary', data: Uint8Array }

export type PluginRoute = {
    method: HttpMethod
    path: string
    mount?: RouteMount
    access: RouteAccess
    principals?: PrincipalKind[]
    bodyContentTypes?: string[]
    rateLimit?: { max: number, timeWindowMs: number }
    unauthenticated?: PluginResponse
    handler(request: PluginRequest): Promise<PluginResponse>
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type RouteMount = 'plugin' | 'api'

export type RouteAccess = 'public' | 'platform-admin' | 'platform-user' | 'engine' | ProjectRouteAccess

export type ProjectRouteAccess = {
    project: {
        permission?: string
        from: ProjectIdSource
    }
}

export type ProjectIdSource =
    | { query: string }
    | { body: string }
    | { param: string }
    | { table: string, param: string, field?: string }

export type PrincipalKind = 'user' | 'api-key' | 'engine'

export type PluginRequest = {
    params: Record<string, string>
    query: Record<string, string | string[] | undefined>
    body: unknown
    rawBody: string | null
    headers: Record<string, string | undefined>
    ip: string
    principal: PluginPrincipal | null
}

export type PluginPrincipal = {
    kind: PrincipalKind
    id: string
    userId: string | null
    platformId: string
    projectId: string | null
}

export type PluginResponse = {
    status?: number
    body?: unknown
    headers?: Record<string, string>
    redirect?: string
}

export type PluginError = Error & {
    status: number
    code: string
    params: Record<string, unknown>
}

export type PluginErrorParams = {
    status: number
    code: string
    params?: Record<string, unknown>
    message?: string
}

export type PluginJobs = {
    every(job: PluginJob): void
}

export type PluginJob = {
    id: string
    intervalMs: number
    handler(): Promise<void>
}

export type PluginEvents = {
    on<E extends keyof HostEvents>(event: E, handler: (payload: HostEvents[E]) => Promise<void>): void
    emitApplicationEvent(event: PluginApplicationEvent): void
}

export type PluginApplicationEvent = {
    action: string
    data: Record<string, unknown>
    actor: ApplicationEventActor
}

export type ApplicationEventActor =
    | { request: PluginRequest }
    | { platformId: string, userId?: string | null, projectId?: string | null, request?: PluginRequest }

export type HostEvents = {
    'flow-run.failed': {
        platformId: string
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
    'application-event': ApplicationEventRecord
    'project-resource.deleted': {
        kind: 'flow' | 'table'
        externalId: string
        userId: string
        projectId: string
        platformId: string
    }
    'project.created': {
        projectId: string
        platformId: string
        ownerId: string
        type: string
        alertReceiverEmail: string | null
    }
}

export type ApplicationEventRecord = {
    id: string
    created: string
    action: string
    platformId: string
    projectId: string | null
    projectDisplayName: string | null
    userId: string | null
    userEmail: string | null
    ip: string | null
    data: Record<string, unknown>
}

export type MailerExtensionPoint = {
    provide(mailer: PluginMailer): void
    send(message: MailMessage): Promise<void>
    isConfigured(): boolean
}

export type PluginMailer = {
    isConfigured(): boolean
    send(message: BrandedMailMessage): Promise<void>
}

export type MailRecipient = {
    email: string
    firstName: string | null
}

export type MailBrand = {
    name: string
    primaryColor: string
    logoUrl: string | null
    iconUrl: string | null
}

export type BrandedMailMessage = MailMessage & { brand: MailBrand }

export type MailMessage =
    | { kind: 'email-verification', platformId: string | null, to: MailRecipient, link: string }
    | { kind: 'password-reset', platformId: string | null, to: MailRecipient, link: string }
    | { kind: 'login-code', platformId: string | null, to: MailRecipient, code: string }
    | { kind: 'email-change-code', platformId: string | null, to: MailRecipient, code: string }
    | { kind: 'invitation', platformId: string, to: MailRecipient, link: string, projectId: string | null }
    | { kind: 'project-member-added', platformId: string, to: MailRecipient, projectId: string | null, link: string }
    | { kind: 'platform-deleted', platformId: string, to: MailRecipient, purgeDate: string }
    | { kind: 'flow-run-failed', platformId: string, to: MailRecipient, projectName: string, flowName: string, stepName: string, errorMessage: string | null, runLink: string }
    | { kind: 'flow-failures-digest', platformId: string, to: MailRecipient, projectName: string, day: string, items: { flowName: string, failures: number, link: string }[] }
    | { kind: 'custom', platformId: string | null, to: MailRecipient, subject: string, text: string, html: string | null, replyTo?: MailReplyTo | null }

export type MailReplyTo = {
    email: string
    name: string | null
}

export type PlanExtensionPoint = {
    grant(params: { features: PlanFeature[] }): void
    setLimits(params: { limits: Partial<Record<PlanLimit, number | null>> }): void
    checkLimit(check: PlanLimitCheck): void
}

export type PlanFeature =
    | 'apiKeysEnabled'
    | 'auditLogEnabled'
    | 'ssoEnabled'
    | 'multipleEmailDomainsEnabled'
    | 'scimEnabled'
    | 'projectRolesEnabled'
    | 'customRolesEnabled'
    | 'globalConnectionsEnabled'
    | 'secretManagersEnabled'
    | 'environmentsEnabled'
    | 'eventStreamingEnabled'
    | 'embeddingEnabled'
    | 'managePiecesEnabled'
    | 'manageTemplatesEnabled'
    | 'customAppearanceEnabled'
    | 'analyticsEnabled'
    | 'chatEnabled'
    | 'agentsEnabled'
    | 'workerGroupsEnabled'

export type PlanLimit = 'billedTeamProjectsLimit' | 'usersLimit' | 'activeFlowsLimit' | 'projectsLimit'

export type PlanLimitCheck = (params: { platformId: string, projectId: string | null, metric: string, additional: number }) => Promise<void>

export type FlagsExtensionPoint = {
    override(params: { id: string, value: FlagValueResolver }): void
}

export type FlagValueResolver = (params: { platformId: string | null, current: unknown }) => Promise<unknown>

export type AccessExtensionPoint = {
    assertProjectPermission(params: { principal: PluginPrincipal, projectId: string, permission: string }): Promise<void>
    getRole(params: { userId: string, projectId: string }): Promise<ProjectRoleRecord | null>
    listPermissions(): string[]
    extend(extension: AccessExtension): void
}

export type AccessExtension = {
    isEnforced?(): boolean
    assertFlowOperation?(params: { userId: string, projectId: string, operation: string }): Promise<void>
    getRole?(params: { userId: string, projectId: string }): Promise<ProjectRoleRecord | null>
    addMember?(params: { projectId: string, userId: string, roleName: string }): Promise<void>
    listMembers?(params: { platformId: string, projectId: string, limit: number }): Promise<ProjectMemberRecord[]>
    listMemberUserIds?(params: { platformId: string, projectId: string }): Promise<string[]>
    getRoleByName?(params: { platformId: string, name: string }): Promise<ProjectRoleRecord | null>
    filterProjectIds?(params: { userId: string, platformId: string, projectIds: string[] }): Promise<string[]>
}

export type ProjectRoleRecord = {
    id: string
    name: string
    permissions: string[]
    platformId: string | null
    type: 'DEFAULT' | 'CUSTOM'
    created: string
    updated: string
}

export type ProjectMemberRecord = {
    id: string
    projectId: string
    platformId: string
    userId: string
    projectRoleId: string
    created: string
    updated: string
    projectRole: ProjectRoleRecord
    user: DirectoryUser
}

export type IdentityExtensionPoint = {
    generateApiKey(): GeneratedApiKey
    hashApiKey(params: { value: string }): string
}

export type GeneratedApiKey = {
    value: string
    hashedValue: string
    truncatedValue: string
}

export type LocalAuthnExtensionPoint = {
    assertCaptcha(params: { token: string | null, request: PluginRequest }): Promise<void>
    findIdentity(params: { identityId: string }): Promise<LocalIdentity | null>
    redeemCode(params: { identityId: string, purpose: LocalAuthnCodePurpose, code: string }): Promise<boolean>
    isValidPassword(params: { password: string }): boolean
    setPassword(params: { identityId: string, newPassword: string }): Promise<LocalIdentity>
    markEmailVerified(params: { identityId: string }): Promise<LocalIdentity>
}

export type LocalAuthnCodePurpose = 'password-reset' | 'email-verification'

export type LocalIdentity = {
    id: string
    created: string
    updated: string
    email: string
    firstName: string
    lastName: string
    verified: boolean
    provider: string
    trackEvents: boolean
    newsLetter: boolean
    imageUrl: string | null
    users: LocalIdentityUser[]
}

export type LocalIdentityUser = {
    userId: string
    platformId: string
}

export type AuthExtensionPoint = {
    completeExternalSignIn(params: ExternalSignIn): Promise<ExternalSignInResult>
    platformIdForRequest(params: { request: PluginRequest }): Promise<string | null>
    provideDomainDirectory(directory: DomainDirectory): void
    onLiveSamlChanged(handler: (params: LiveSamlChange) => Promise<LiveSamlOutcome>): void
    provideThirdPartyRedirectUrl(resolver: () => Promise<string | null>): void
}

export type ExternalSignIn = {
    provider: 'GOOGLE' | 'SAML'
    email: string
    firstName: string
    lastName: string
    imageUrl?: string | null
    platformId: string | null
    ip: string
}

export type ExternalSignInResult = {
    response: Record<string, unknown>
    signedUp: boolean
}

export type DomainDirectory = {
    verifiedDomains(params: { platformId: string }): Promise<string[]>
    platformForDomain(params: { domain: string }): Promise<string | null>
}

export type LiveSamlChange = {
    platformId: string
    saml: LiveSamlConfig | null
    tx: SqlExecutor
}

export type LiveSamlConfig = {
    idpMetadata: string
    idpCertificate: string
    attributeMapping?: { email: string, firstName: string, lastName: string }
}

export type LiveSamlOutcome = 'connected' | 'enabled' | 'replaced' | 'disabled' | 'unchanged'

export type PluginDirectory = {
    findUser(params: { platformId: string, id?: string, externalId?: string, email?: string }): Promise<DirectoryUser | null>
    listUsers(params: { platformId: string, offset: number, limit: number, email?: string, externalId?: string }): Promise<{ total: number, items: DirectoryUser[] }>
    upsertUser(params: UpsertDirectoryUser): Promise<DirectoryUser>
    updateUser(params: { userId: string, firstName?: string, lastName?: string, platformRole?: PlatformRoleName, active?: boolean, externalId?: string | null }): Promise<DirectoryUser>
    findProject(params: { platformId: string, id?: string, externalId?: string }): Promise<DirectoryProject | null>
    upsertProject(params: UpsertDirectoryProject): Promise<DirectoryProject>
    deleteProject(params: { projectId: string }): Promise<void>
    setMember(params: { projectId: string, userId: string, roleName: string | null }): Promise<void>
    listMembers(params: { projectId: string }): Promise<{ userId: string, roleName: string }[]>
    issueSession(params: { userId: string, platformId: string, projectId: string | null }): Promise<Record<string, unknown>>
    addAllowedEmbedOrigins(params: { platformId: string, origins: string[] }): Promise<string[]>
}

export type PlatformRoleName = 'ADMIN' | 'MEMBER' | 'OPERATOR'

export type DirectoryUser = {
    id: string
    email: string
    firstName: string
    lastName: string
    externalId: string | null
    active: boolean
    platformRole: PlatformRoleName
    imageUrl: string | null
    created: string
    updated: string
}

export type UpsertDirectoryUser = {
    platformId: string
    email: string
    firstName: string
    lastName: string
    provider: 'EMAIL' | 'GOOGLE' | 'SAML' | 'JWT'
    externalId?: string | null
    platformRole?: PlatformRoleName
}

export type DirectoryProject = {
    id: string
    platformId: string
    externalId: string | null
    displayName: string
}

export type UpsertDirectoryProject = {
    platformId: string
    externalId: string
    displayName: string
    ownerId?: string
    concurrencyPool?: { key: string, limit: number } | null
    pieceSetKey?: string | null
}

export type CredentialsExtensionPoint = {
    provide(resolver: SecretResolver): void
    resolve<T>(params: { value: T, platformId: string, projectIds?: string[] }): Promise<T>
}

export type SecretResolver = {
    resolve(params: { reference: SecretReference, platformId: string, projectIds: string[] | null }): Promise<string>
}

export type SecretReference = {
    connectionId: string
    params: string[]
}

export type PiecesExtensionPoint = {
    provideVisibility(resolver: (params: { platformId: string | null, projectId: string | null }) => Promise<PieceVisibility | null>): void
    provideRequiredActions(resolver: (params: { platformId: string, projectId: string }) => Promise<RequiredActionsPolicy | null>): void
}

export type PieceVisibility = {
    isPieceVisible(params: { pieceName: string }): boolean
    isActionVisible(params: { pieceName: string, actionName: string }): boolean
    isTriggerVisible(params: { pieceName: string, triggerName: string }): boolean
}

export type RequiredActionsPolicy = {
    mode: 'any' | 'all'
    actions: Record<string, string[]>
}

export type TemplatesExtensionPoint = {
    provide(store: PlatformTemplateStore): void
}

export type PlatformTemplateStore = {
    create(params: { platformId: string, template: PlatformTemplateInput }): Promise<PlatformTemplateRecord>
    update(params: { id: string, template: PlatformTemplateUpdate }): Promise<PlatformTemplateRecord | null>
}

export type PlatformTemplateTag = {
    title: string
    color: string
    icon?: string
}

export type PlatformTemplateStatus = 'PUBLISHED' | 'ARCHIVED'

export type PlatformTemplateInput = {
    name: string
    summary: string
    description: string
    tags: PlatformTemplateTag[]
    blogUrl: string | null
    metadata: Record<string, unknown> | null
    author: string
    categories: string[]
    pieces: string[]
    flows: Record<string, unknown>[]
}

export type PlatformTemplateUpdate = Partial<PlatformTemplateInput & { status: PlatformTemplateStatus }>

export type PlatformTemplateRecord = PlatformTemplateInput & {
    id: string
    created: string
    updated: string
    type: 'CUSTOM'
    platformId: string
    status: PlatformTemplateStatus
    tables: Record<string, unknown>[] | null
}

export type PluginFiles = {
    save(params: { platformId: string, projectId: string | null, type: string, fileName: string, data: Uint8Array }): Promise<{ id: string }>
    read(params: PluginFileRef): Promise<Uint8Array>
    delete(params: PluginFileRef): Promise<void>
}

export type PluginFileRef = {
    id: string
    platformId: string
    projectId: string | null
}

export type PluginProjects = {
    exportState(params: { projectId: string }): Promise<ProjectStateSnapshot>
    applyOperations(params: { projectId: string, userId: string | null, operations: ProjectContentOperation[] }): Promise<{ errors: ProjectContentError[] }>
    provideApprovalGate(gate: PublishApprovalGate): void
    publishVersion(params: PublishVersionParams): Promise<void>
    unlockVersion(params: { projectId: string, flowId: string, flowVersionId: string }): Promise<void>
    tryExclusive<T>(params: { projectId: string, name: string, fn: () => Promise<T> }): Promise<ExclusiveResult<T>>
    readonly pieces: ProjectPieces
}

export type ExclusiveResult<T> = { acquired: true, value: T } | { acquired: false }

export type ProjectPieces = {
    currentRelease(): string
    availability(params: { platformId: string, pieces: PieceRef[] }): Promise<PieceAvailability[]>
    install(params: { platformId: string, name: string, version: string }): Promise<PieceInstallResult>
    installArchive(params: { platformId: string, name: string, version: string, archive: Uint8Array }): Promise<PieceInstallResult>
}

export type PieceRef = {
    name: string
    version: string
}

export type PieceAvailability = {
    name: string
    version: string
    resolvedVersion: string | null
    installedVersions: string[]
    installableVersion: string | null
}

export type PieceInstallResult = { ok: true, name: string, version: string } | { ok: false, message: string }

export type PublishApprovalGate = {
    needsApproval(params: { platformId: string, projectId: string, flowId: string, userId: string | null }): Promise<boolean>
    submit(params: PublishApprovalSubmission): Promise<void>
}

export type PublishApprovalSubmission = {
    platformId: string
    projectId: string
    flowId: string
    flowVersionId: string
    userId: string | null
    requestedStatus: 'ENABLED' | 'DISABLED'
}

export type PublishVersionParams = {
    projectId: string
    flowId: string
    flowVersionId: string
    userId: string | null
    status: 'ENABLED' | 'DISABLED'
}

export type ProjectStateSnapshot = {
    flows: FlowSnapshot[]
    tables: TableSnapshot[]
    folders: FolderSnapshot[]
    connections: ConnectionSnapshot[]
}

export type FlowSnapshot = {
    id: string
    externalId: string
    status: string
    folderId: string | null
    folderExternalId: string | null
    publishedVersionId: string | null
    version: FlowVersionSnapshot
}

export type FlowVersionSnapshot = {
    displayName: string
    trigger: unknown
    schemaVersion: string | null
    notes: unknown[] | null
}

export type TableSnapshot = {
    id: string
    name: string
    externalId: string
    status: string | null
    trigger: string | null
    fields: TableFieldSnapshot[]
}

export type TableFieldSnapshot = {
    name: string
    type: string
    externalId: string
    data: { options: { value: string }[] } | null
}

export type FolderSnapshot = {
    externalId: string
    displayName: string
    displayOrder: number
}

export type ConnectionSnapshot = {
    externalId: string
    pieceName: string
    displayName: string
}

export type ProjectContentOperation =
    | { kind: 'flow', op: 'create' | 'update', flow: FlowSnapshot }
    | { kind: 'flow', op: 'delete', externalId: string }
    | { kind: 'table', op: 'create' | 'update', table: TableSnapshot }
    | { kind: 'table', op: 'delete', externalId: string }
    | { kind: 'folder', op: 'create' | 'update', folder: FolderSnapshot }
    | { kind: 'folder', op: 'delete', externalId: string }
    | { kind: 'connection', op: 'create' | 'update', connection: ConnectionSnapshot }

export type ProjectContentError = {
    kind: ProjectContentOperation['kind']
    op: ProjectContentOperation['op']
    externalId: string
    message: string
}

export type PluginConnections = {
    listGlobal(params: ListGlobalConnectionsParams): Promise<GlobalConnectionPage>
    upsertGlobal(params: { principal: PluginPrincipal, ip: string, input: GlobalConnectionInput }): Promise<GlobalConnectionRecord>
    updateGlobal(params: { principal: PluginPrincipal, id: string, update: GlobalConnectionUpdate }): Promise<GlobalConnectionRecord>
    deleteGlobal(params: { principal: PluginPrincipal, ip: string, id: string }): Promise<void>
}

export type ListGlobalConnectionsParams = {
    platformId: string
    cursor: string | null
    limit: number
    pieceNames?: string[]
    displayName?: string
    statuses?: string[]
}

export type GlobalConnectionInput = {
    displayName: string
    pieceName: string
    pieceVersion?: string
    externalId?: string
    type: string
    value: Record<string, unknown>
    projectIds: string[]
    metadata?: Record<string, unknown>
    preSelectForNewProjects?: boolean
}

export type GlobalConnectionUpdate = {
    displayName: string
    projectIds?: string[]
    metadata?: Record<string, unknown>
    preSelectForNewProjects?: boolean
}

export type GlobalConnectionPage = {
    data: GlobalConnectionRecord[]
    next: string | null
    previous: string | null
}

export type GlobalConnectionRecord = {
    id: string
    created: string
    updated: string
    externalId: string
    displayName: string
    type: string
    pieceName: string
    pieceVersion: string
    projectIds: string[]
    platformId: string | null
    scope: string
    status: string
    ownerId: string | null
    owner: Record<string, unknown> | null
    metadata: Record<string, unknown> | null
    flowIds: string[] | null
    preSelectForNewProjects: boolean
    usingSecretManager: boolean
}

export type OAuth2ExtensionPoint = {
    providePlatformApps(provider: PlatformOAuth2Provider): void
}

export type PlatformOAuth2Provider = {
    requestToken(params: PlatformOAuth2TokenRequest): Promise<PlatformOAuth2TokenResult>
}

export type PlatformOAuth2TokenRequest = {
    platformId: string
    pieceName: string
    clientId: string
    tokenUrl: string
    authorizationMethod: OAuth2AuthorizationMethodName
    resource: string | null
    grant: PlatformOAuth2Grant
}

export type OAuth2AuthorizationMethodName = 'BODY' | 'HEADER'

export type PlatformOAuth2Grant =
    | { type: 'authorization_code', code: string, redirectUrl: string, codeVerifier: string | null }
    | { type: 'refresh_token', refreshToken: string }

export type PlatformOAuth2TokenResult =
    | { ok: true, token: Record<string, unknown> }
    | { ok: false, status: number, error: string, description: string | null }

export type UsageExtensionPoint = {
    onCredits(handler: (event: CreditUsageEvent) => Promise<void>): void
    platformPlan(params: { platformId: string }): Promise<Record<string, unknown>>
}

export type CreditUsageSource = 'flow_run' | 'ai' | 'chat' | 'agent_draft' | 'mcp' | 'ai_usage'

export type CreditUsageEvent = {
    platformId: string
    projectId: string | null
    source: CreditUsageSource
    credits: number
    idempotencyKey: string
    occurredAt: string
}

export type AgentsExtensionPoint = {
    provide(handlers: AgentHandlers): void
    enqueueRun(params: { job: AgentRunJob }): Promise<void>
    cancelQueuedRun(params: { runId: string, platformId: string, projectId: string | null }): Promise<boolean>
    enqueuePersonalization(params: { job: AgentPersonalizationJob }): Promise<void>
    emitChatEvent(params: { userId: string, conversationId: string, runId: string | null, event: AgentChatEvent }): void
    emitPersonalizationProgress(params: { userId: string, event: Record<string, unknown> }): void
    userProjects(params: { platformId: string, userId: string }): Promise<AgentProject[]>
    storeFile(params: AgentFileToStore): Promise<{ fileId: string, url: string }>
    loadFile(params: { platformId: string, conversationId: string, fileId: string }): Promise<AgentStoredFile>
    fileUrl(params: { platformId: string, fileId: string }): Promise<string>
    deleteConversationFiles(params: { platformId: string, conversationId: string }): Promise<void>
    resumeFlowStep(params: { projectId: string, flowRunId: string, waitpointId: string, output: unknown }): Promise<void>
    runPieceAction(params: AgentPieceActionRun): Promise<AgentToolResult>
    runPieceTool(params: AgentPieceToolRun): Promise<{ result: AgentToolResult, resolvedInput: Record<string, unknown>, actionDisplayName: string }>
    resolveFlowTools(params: { projectId: string, tools: AgentFlowToolRef[] }): Promise<AgentResolvedFlowTool[]>
    runFlowTool(params: { projectId: string, flowId: string, toolInput: Record<string, unknown> }): Promise<AgentToolResult>
    searchKnowledgeBase(params: { platformId: string, projectId: string, knowledgeBaseFileId: string, query: string }): Promise<AgentToolResult>
    runCode(params: AgentCodeRun): Promise<AgentCodeRunResult>
    revalidateConnection(params: { platformId: string, projectId: string, connectionId: string }): Promise<{ status: string }>
}

export type AgentCodeRun = {
    projectId: string
    code: string
    packageJson?: string
    input: Record<string, unknown>
}

export type AgentCodeRunResult = {
    status: 'succeeded' | 'failed' | 'timeout' | 'internal_error'
    runId?: string
    output?: unknown
    errorMessage?: string
}

export type AgentHandlers = {
    getRunConfig?(input: AgentRunConfigRequest): Promise<AgentRunConfig>
    saveMessages?(input: AgentSaveMessagesInput): Promise<void>
    beginTask?(input: { platformId: string, conversationId: string, title: string, taskId?: string }): Promise<{ taskId: string, claimId: string, messages: unknown[] }>
    finishTask?(input: AgentFinishTaskInput): Promise<void>
    saveFile?(input: AgentSaveFileInput): Promise<{ fileId: string, url: string }>
    readFile?(input: { platformId: string, projectId?: string, conversationId: string, fileId: string, markReadForRunId?: string }): Promise<AgentStoredFile>
    updateProgress?(input: AgentProgressInput): Promise<void>
    heartbeat?(input: { conversationId: string, runId?: string }): Promise<void>
    creditsLeft?(input: { platformId: string, conversationId: string, pendingCredits: number }): Promise<number | null>
    updateProjectContext?(input: { conversationId: string, runId?: string, projectId: string | null, provider?: string, providerConfigId?: string }): Promise<void>
    executeTool?(input: AgentToolCallInput): Promise<{ result: unknown, cancelReason?: string }>
    executePieceTool?(input: AgentPieceToolInput): Promise<{ result: unknown, resolvedInput: Record<string, unknown>, actionDisplayName: string, connectionLabel?: string }>
    executeKnowledgeBaseTool?(input: { conversationId: string, runId?: string, toolName: string, provider?: string, providerConfigId?: string, knowledgeBaseFileId: string, query: string }): Promise<{ result: unknown }>
    executeFlowTool?(input: { conversationId: string, runId?: string, flowRunId?: string, toolName: string, flowId: string, flowVersionId?: string, toolInput: Record<string, unknown>, returnsResponse: boolean }): Promise<{ result: unknown }>
    updateFlowStepProgress?(input: { conversationId: string, flowRunId: string, output: unknown, sequence: number }): Promise<void>
    resumeFlowStep?(input: { conversationId: string, flowRunId: string, waitpointId: string, output: unknown }): Promise<void>
    sendEmail?(input: { conversationId: string, runId?: string, platformId: string, userId: string, to: string[], subject: string, body: string, gateId?: string }): Promise<{ sent: boolean, message: string, blockedRecipients?: string[] }>
    personalizationConfig?(input: AgentPersonalizationRef): Promise<AgentPersonalizationConfig | null>
    personalizationPrefillConfig?(input: { platformId: string, userId: string }): Promise<{ email: string | null, apolloApiKey: string | null }>
    savePersonalizationResult?(input: AgentPersonalizationRef & { status: 'READY' | 'FAILED', profile: unknown, useCases: unknown }): Promise<void>
    savePersonalizationPrefill?(input: { platformId: string, userId: string, role: string | null, confidence: 'low' | 'medium' | 'high' | null }): Promise<void>
    sendPersonalizationProgress?(input: AgentPersonalizationRef & { phase: string, message: string }): Promise<void>
    sweepStaleConversations?(): Promise<void>
    sweepRetention?(): Promise<void>
    assertAgentsResolve?(input: { projectId: string, agentExternalIds: string[] }): Promise<void>
}

export type AgentRunSourceName = 'CHAT' | 'FLOW_STEP' | 'AGENT' | 'AGENT_BUILDER'

export type AgentMessageFile = {
    name: string
    mimeType: string
    data: string
}

export type AgentRunJob = {
    conversationId: string
    runId: string
    platformId: string
    projectId: string | null
    userId: string
    userMessage: string
    source: AgentRunSourceName
    modelName: string | null
    modelTierId?: string
    provider?: string
    providerConfigId?: string
    files?: AgentMessageFile[]
    messageSource?: 'onboarding'
    pageContext?: Record<string, unknown>
    adminPageContext?: Record<string, unknown>
    agentId?: string
    flowId?: string
    flowRunId?: string
    waitpointId?: string
    maxSteps?: number
    tools?: unknown[]
    flowTools?: AgentResolvedFlowTool[]
    structuredOutput?: unknown[]
    promptOverride?: Record<string, unknown>
    dryRun?: boolean
    discoveryOnly?: boolean
}

export type AgentToolResult = {
    content: { type: 'text', text: string }[]
    structuredContent?: Record<string, unknown>
    isError?: boolean
}

export type AgentPieceActionRun = {
    projectId: string
    pieceName: string
    pieceVersion?: string
    actionName: string
    input: Record<string, unknown>
    connectionExternalId?: string
}

export type AgentPieceToolRun = {
    platformId: string
    projectId: string
    pieceName: string
    pieceVersion: string
    actionName: string
    instruction: string
    pinnedInput: Record<string, unknown>
    connectionExternalId?: string
    model: { providerConfigId?: string, modelId: string }
}

export type AgentFlowToolRef = {
    toolName: string
    externalFlowId: string
    flowDisplayName?: string
}

export type AgentResolvedFlowTool = {
    toolName: string
    flowId: string
    flowVersionId?: string
    description: string
    inputSchema: Record<string, unknown>
    returnsResponse: boolean
}

export type AgentPersonalizationJob = {
    platformId: string
    projectId: string | null
    userId: string
    scope: 'company' | 'user'
    website: string | null
    companyText: string | null
    role: string | null
    prefillOnly: boolean
    researchToken: string | null
}

export type AgentChatEvent =
    | { type: 'FINISHED', data: { conversationId: string } }
    | { type: 'ERROR', data: { message: string, code?: string } }
    | { type: 'TITLE_UPDATE', data: { title: string } }

export type AgentProject = {
    id: string
    displayName: string
    type: string
}

export type AgentFileToStore = {
    platformId: string
    projectId: string | null
    conversationId: string
    data: Uint8Array
    mediaType: string
    fileName: string | null
}

export type AgentStoredFile = {
    data: Uint8Array
    mimeType?: string
    fileName?: string
}

export type AgentRunConfigRequest = {
    provider?: string
    providerConfigId?: string
    conversationId: string
    runId?: string
    platformId: string
    userId: string
    source?: string
    messageSource?: string
    pageContext?: Record<string, unknown>
    adminPageContext?: Record<string, unknown>
    agentId?: string
    flowRunId?: string
    waitpointId?: string
    projectId?: string | null
    userMessage: string
    modelName: string | null
    modelTierId?: string
    files?: AgentMessageFile[]
    promptOverride?: Record<string, unknown>
    dryRun?: boolean
    discoveryOnly?: boolean
}

export type AgentRunConfig = {
    source: AgentRunSourceName
    projectId: string | null
    model: AgentModelChoice
    mcp: boolean
    agentId?: string
    systemPrompt: string
    messages: unknown[]
    allMessages: unknown[]
    previousUiMessages: unknown[]
    readsData?: boolean
    projects: AgentProject[]
    guides: Record<string, string>
    taskSystemPrompt?: string
    emailEnabled: boolean
    agentsAvailable: boolean
    userEmail: string
}

export type AgentModelChoice = {
    modelTierId: string | null
    provider: string | null
    providerConfigId: string | null
    modelName: string | null
}

export type AgentSaveMessagesInput = {
    conversationId: string
    runId?: string
    messages: unknown[]
    uiMessages: unknown[]
    title?: string
    modelName?: string
    answeredBy?: { provider: string, modelId: string }
    failure?: { message: string, userMessage?: string }
}

export type AgentFinishTaskInput = {
    platformId: string
    conversationId: string
    taskId: string
    claimId: string
    status: 'DONE' | 'BLOCKED' | 'FAILED'
    messages: unknown[]
    summary: string | null
    artifacts: { type: string, id: string, name: string }[]
}

export type AgentSaveFileInput = {
    platformId: string
    projectId?: string
    conversationId: string
    data: Uint8Array
    mediaType: string
    fileName?: string
}

export type AgentProgressInput = {
    conversationId: string
    runId?: string
    uiMessages?: unknown[]
    messages?: unknown[]
    turn?: { baseMessageCount: number, messages: unknown[], baseUiMessageCount: number, uiMessages: unknown[] }
}

export type AgentToolCallInput = {
    runId?: string
    toolName: string
    toolInput: Record<string, unknown>
    platformId: string
    userId: string
    source: string
    conversationId?: string
}

export type AgentPieceToolInput = {
    conversationId: string
    runId?: string
    flowRunId?: string
    toolName: string
    instruction: string
    provider?: string
    providerConfigId?: string
    modelId: string
    piece: Record<string, unknown>
}

export type AgentPersonalizationRef = {
    platformId: string
    userId: string
    scope: 'company' | 'user'
    researchToken: string | null
}

export type AgentPersonalizationConfig = {
    projectId: string | null
    user: { firstName: string, lastName: string, email: string }
    platformName: string
    website: string | null
    companyText: string | null
    role: string | null
    companyProfile: Record<string, unknown> | null
}
