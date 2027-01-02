import type {
  ButtonHTMLAttributes,
  ComponentType,
  HTMLAttributes,
  InputHTMLAttributes,
  LabelHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

export function defineWebPlugin(plugin: WebPlugin): WebPlugin {
  return plugin;
}

export const WEB_SDK_VERSION = '0.6.0';

export type WebPlugin = {
  id: string;
  pages?: PluginPage[];
  menu?: PluginMenuItem[];
  agentMcpTools?: AgentMcpToolSource[];
  translations?: Record<string, Record<string, string>>;
};

export type PageAccess = 'platform-admin' | 'platform-user';

export type PagePlacement = 'app' | 'platform-admin';

export type PlatformAdminGroup =
  | 'platform'
  | 'integrations'
  | 'resources'
  | 'security'
  | 'developers'
  | 'operations'
  | 'account';

export type PluginPage = {
  path: string;
  access: PageAccess;
  title: string;
  component: ComponentType<PageProps>;
  placement?: PagePlacement;
};

export type PluginMenuItem = {
  label: string;
  path: string;
  access: PageAccess;
  icon?: ComponentType<{ className?: string }>;
  placement?: PagePlacement;
  group?: PlatformAdminGroup;
};

export type AgentMcpToolSource = {
  id: string;
  label: string;
  description?: string;
  owns(tool: PluginMcpTool): boolean;
  component: ComponentType<AgentMcpToolEditorProps>;
};

export type AgentMcpToolEditorProps = PageProps & {
  projectId: string | null;
  tool: PluginMcpTool | null;
  takenToolNames: string[];
  save(tool: PluginMcpTool): void;
  cancel(): void;
};

export type PluginMcpTool = {
  toolName: string;
  serverUrl: string;
  auth: PluginMcpToolAuth;
};

export type PluginMcpToolAuth =
  | { type: 'none' }
  | { type: 'access_token'; accessToken: string };

export type PageProps = {
  plugin: { id: string };
  ui: UiKit;
  api: PluginApi;
  t: Translate;
};

export type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export type PluginApi = {
  get<T>(path: string, query?: Record<string, string>): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
  errorMessage(error: unknown): string | null;
  websocket(path: string, options?: PluginSocketOptions): Promise<WebSocket>;
};

export type PluginSocketOptions = {
  query?: Record<string, string>;
  binaryType?: BinaryType;
  timeoutMs?: number;
};

export type PluginSocketError = Error & {
  closeCode: number;
};

export type ButtonVariant =
  | 'default'
  | 'secondary'
  | 'destructive'
  | 'outline'
  | 'ghost'
  | 'link';

export type UiButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'default' | 'sm' | 'lg';
  loading?: boolean;
};

export type UiInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'>;

export type UiTextareaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'style'
>;

export type UiSwitchProps = {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export type UiKit = {
  Button: ComponentType<UiButtonProps>;
  Input: ComponentType<UiInputProps>;
  Textarea: ComponentType<UiTextareaProps>;
  Label: ComponentType<LabelHTMLAttributes<HTMLLabelElement>>;
  Switch: ComponentType<UiSwitchProps>;
  Card: ComponentType<HTMLAttributes<HTMLDivElement>>;
  CardHeader: ComponentType<HTMLAttributes<HTMLDivElement>>;
  CardTitle: ComponentType<HTMLAttributes<HTMLDivElement>>;
  CardDescription: ComponentType<HTMLAttributes<HTMLDivElement>>;
  CardContent: ComponentType<HTMLAttributes<HTMLDivElement>>;
  CardFooter: ComponentType<HTMLAttributes<HTMLDivElement>>;
  toast: {
    success(message: string): void;
    error(message: string): void;
  };
};
