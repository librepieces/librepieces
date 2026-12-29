export enum ActivepiecesClientEventName {
  CLIENT_INIT = 'CLIENT_INIT',
  CLIENT_AUTHENTICATION_SUCCESS = 'CLIENT_AUTHENTICATION_SUCCESS',
  CLIENT_AUTHENTICATION_FAILED = 'CLIENT_AUTHENTICATION_FAILED',
  CLIENT_CONFIGURATION_FINISHED = 'CLIENT_CONFIGURATION_FINISHED',
  CLIENT_ROUTE_CHANGED = 'CLIENT_ROUTE_CHANGED',
  CLIENT_BUILDER_HOME_BUTTON_CLICKED = 'CLIENT_BUILDER_HOME_BUTTON_CLICKED',
  CLIENT_SHOW_CONNECTION_IFRAME = 'CLIENT_SHOW_CONNECTION_IFRAME',
  CLIENT_NEW_CONNECTION_DIALOG_CLOSED = 'CLIENT_NEW_CONNECTION_DIALOG_CLOSED',
  CLIENT_CONNECTION_NAME_IS_INVALID = 'CLIENT_CONNECTION_NAME_IS_INVALID',
  CLIENT_CONNECTION_PIECE_NOT_FOUND = 'CLIENT_CONNECTION_PIECE_NOT_FOUND',
  CLIENT_SHOW_MCP_IFRAME = 'CLIENT_SHOW_MCP_IFRAME',
  CLIENT_MCP_SETTINGS_DIALOG_CLOSED = 'CLIENT_MCP_SETTINGS_DIALOG_CLOSED',
  CLIENT_MCP_OAUTH_APPROVED = 'CLIENT_MCP_OAUTH_APPROVED',
  CLIENT_MCP_OAUTH_DENIED = 'CLIENT_MCP_OAUTH_DENIED',
}

export enum ActivepiecesVendorEventName {
  VENDOR_INIT = 'VENDOR_INIT',
  VENDOR_ROUTE_CHANGED = 'VENDOR_ROUTE_CHANGED',
}

export const NEW_CONNECTION_QUERY_PARAMS = {
  name: 'pieceName',
  connectionName: 'connectionName',
  randomId: 'randomId',
};

type EmbedEvent<T, D> = {
  type: T;
  data: D;
};

type NoData = Record<string, never>;

export type ActivepiecesClientInit = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_INIT,
  NoData
>;

export type ActivepiecesClientAuthenticationSuccess = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_AUTHENTICATION_SUCCESS,
  NoData
>;

export type ActivepiecesClientAuthenticationFailed = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_AUTHENTICATION_FAILED,
  unknown
>;

export type ActivepiecesClientConfigurationFinished = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_CONFIGURATION_FINISHED,
  NoData
>;

export type ActivepiecesClientRouteChanged = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_ROUTE_CHANGED,
  { route: string }
>;

export type ActivepiecesClientBuilderHomeButtonClicked = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_BUILDER_HOME_BUTTON_CLICKED,
  { route: string }
>;

export type ActivepiecesClientShowConnectionIframe = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_SHOW_CONNECTION_IFRAME,
  NoData
>;

export type ActivepiecesNewConnectionDialogClosed = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_NEW_CONNECTION_DIALOG_CLOSED,
  { connection?: { id: string; name: string } }
>;

export type ActivepiecesClientConnectionNameIsInvalid = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_CONNECTION_NAME_IS_INVALID,
  { error: string }
>;

export type ActivepiecesClientConnectionPieceNotFound = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_CONNECTION_PIECE_NOT_FOUND,
  { error: string }
>;

export type ActivepiecesClientShowMcpIframe = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_SHOW_MCP_IFRAME,
  NoData
>;

export type ActivepiecesClientMcpSettingsDialogClosed = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_MCP_SETTINGS_DIALOG_CLOSED,
  NoData
>;

export type ActivepiecesClientMcpOAuthApproved = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_MCP_OAUTH_APPROVED,
  { redirectUrl: string }
>;

export type ActivepiecesClientMcpOAuthDenied = EmbedEvent<
  ActivepiecesClientEventName.CLIENT_MCP_OAUTH_DENIED,
  NoData
>;

export type ActivepiecesVendorInit = EmbedEvent<
  ActivepiecesVendorEventName.VENDOR_INIT,
  {
    jwtToken: string;
    mode?: 'light' | 'dark';
    locale?: string;
    initialRoute?: string;
    hideSidebar: boolean;
    hideFlowNameInBuilder?: boolean;
    hideConnectionsInBuilder?: boolean;
    disableNavigationInBuilder: boolean | 'keep_home_button_only';
    hideFolders?: boolean;
    hideTables?: boolean;
    sdkVersion?: string;
    fontUrl?: string;
    fontFamily?: string;
    hideExportAndImportFlow?: boolean;
    emitHomeButtonClickedEvent?: boolean;
    homeButtonIcon?: 'back' | 'logo';
    hideDuplicateFlow?: boolean;
    hideFlowsPageNavbar?: boolean;
    hidePageHeader?: boolean;
    hideActiveUsers?: boolean;
    hideGlobalSearch?: boolean;
    hideReplaceConnection?: boolean;
    formulasDocsUrl?: string;
    gtmContainerId?: string;
    clarityProjectId?: string;
  }
>;

export type ActivepiecesVendorRouteChanged = EmbedEvent<
  ActivepiecesVendorEventName.VENDOR_ROUTE_CHANGED,
  { vendorRoute: string }
>;
