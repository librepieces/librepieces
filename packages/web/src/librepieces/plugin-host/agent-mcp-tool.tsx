import {
  AgentMcpTool,
  AgentTool,
  AgentToolType,
  McpAuthConfig,
  McpAuthType,
  McpProtocol,
} from '@activepieces/shared';
import { t } from 'i18next';
import { ChevronRight, Server } from 'lucide-react';
import { ReactElement, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { authenticationSession } from '@/lib/authentication-session';

import { AgentMcpToolSource, PluginMcpTool } from '../sdk/web';

import { pagePropsFactory } from './page-props';
import { pluginRegistry } from './registry';

export function PluginAgentMcpDialog({
  open,
  tools,
  editing: editingOrUnset,
  onToolsUpdate,
  onClose,
  manual,
}: PluginAgentMcpDialogProps): ReactElement {
  const editing = editingOrUnset ?? null;
  const sources = useMemo(() => listSources(), []);
  const [choice, setChoice] = useState<string | null>(null);
  const [lastView, setLastView] = useState<EditorView | null>(null);

  const editingAsPlugin =
    editing === null ? null : toPluginTool({ tool: editing });
  const owner =
    editingAsPlugin === null
      ? null
      : sources.find((entry) => entry.source.owns(editingAsPlugin)) ?? null;
  const picked =
    owner ?? sources.find((entry) => entryKey(entry) === choice) ?? null;
  const pickedKey = picked === null ? null : entryKey(picked);

  useEffect(() => {
    if (!open) {
      setChoice(null);
      return;
    }
    setLastView({ entryKey: pickedKey, editing });
  }, [open, pickedKey, editing]);

  if (sources.length === 0) {
    return manual;
  }
  if (editing !== null && owner === null) {
    return manual;
  }
  if (editing === null && choice === MANUAL) {
    return manual;
  }

  const shownEditing = open ? editing : lastView?.editing ?? null;
  const active = open
    ? picked
    : sources.find((entry) => entryKey(entry) === lastView?.entryKey) ?? null;

  const close = () => {
    setChoice(null);
    onClose();
  };

  const save = (tool: PluginMcpTool) => {
    const saved = toAgentTool({ tool });
    if (editing !== null) {
      onToolsUpdate(
        tools.map((existing) =>
          existing.type === AgentToolType.MCP &&
          existing.toolName === editing.toolName
            ? saved
            : existing,
        ),
      );
      toast(t('MCP server updated successfully'));
    } else {
      onToolsUpdate([...tools, saved]);
      toast(t('MCP server added successfully'));
    }
    close();
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        {active === null ? (
          <SourceChooser
            sources={sources}
            onPick={(entry) => setChoice(entryKey(entry))}
            onManual={() => setChoice(MANUAL)}
          />
        ) : (
          <SourceEditor
            entry={active}
            editing={
              shownEditing === null
                ? null
                : toPluginTool({ tool: shownEditing })
            }
            takenToolNames={tools
              .filter((tool) => tool.toolName !== editing?.toolName)
              .map((tool) => tool.toolName)}
            save={save}
            cancel={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SourceChooser({
  sources,
  onPick,
  onManual,
}: {
  sources: SourceEntry[];
  onPick: (entry: SourceEntry) => void;
  onManual: () => void;
}): ReactElement {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('Add MCP Server')}</DialogTitle>
        <DialogDescription>
          {t('Pick where the server comes from.')}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        {sources.map((entry) => (
          <ChoiceRow
            key={entryKey(entry)}
            label={pagePropsFactory.translate({
              pluginId: entry.pluginId,
              key: entry.source.label,
            })}
            description={
              entry.source.description === undefined
                ? null
                : pagePropsFactory.translate({
                    pluginId: entry.pluginId,
                    key: entry.source.description,
                  })
            }
            onClick={() => onPick(entry)}
          />
        ))}
        <ChoiceRow
          label={t('Manual server')}
          description={t('Enter a server URL and its authentication.')}
          onClick={onManual}
        />
      </div>
    </>
  );
}

function ChoiceRow({
  label,
  description,
  onClick,
}: {
  label: string;
  description: string | null;
  onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3 rounded-md border px-4 py-3 text-left hover:bg-gray-3 transition-colors"
    >
      <Server className="size-4 shrink-0 text-gray-11" />
      <span className="flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {description !== null && (
          <span className="block text-xs text-gray-11">{description}</span>
        )}
      </span>
      <ChevronRight className="size-4 text-gray-11" />
    </button>
  );
}

function SourceEditor({
  entry,
  editing,
  takenToolNames,
  save,
  cancel,
}: {
  entry: SourceEntry;
  editing: PluginMcpTool | null;
  takenToolNames: string[];
  save: (tool: PluginMcpTool) => void;
  cancel: () => void;
}): ReactElement {
  const Editor = entry.source.component;
  const props = useMemo(
    () => pagePropsFactory.create({ pluginId: entry.pluginId }),
    [entry.pluginId],
  );
  return (
    <Editor
      {...props}
      projectId={authenticationSession.getProjectId()}
      tool={editing}
      takenToolNames={takenToolNames}
      save={save}
      cancel={cancel}
    />
  );
}

function listSources(): SourceEntry[] {
  return pluginRegistry.list().flatMap((plugin) =>
    (plugin.agentMcpTools ?? []).map((source) => ({
      pluginId: plugin.id,
      source,
    })),
  );
}

function entryKey(entry: SourceEntry): string {
  return `${entry.pluginId}:${entry.source.id}`;
}

function toPluginTool({ tool }: { tool: AgentMcpTool }): PluginMcpTool {
  return {
    toolName: tool.toolName,
    serverUrl: tool.serverUrl,
    auth:
      tool.auth.type === McpAuthType.ACCESS_TOKEN
        ? { type: 'access_token', accessToken: tool.auth.accessToken }
        : { type: 'none' },
  };
}

function toAgentTool({ tool }: { tool: PluginMcpTool }): AgentMcpTool {
  return {
    type: AgentToolType.MCP,
    toolName: tool.toolName,
    serverUrl: tool.serverUrl,
    protocol: McpProtocol.STREAMABLE_HTTP,
    auth: toAuthConfig({ tool }),
  };
}

function toAuthConfig({ tool }: { tool: PluginMcpTool }): McpAuthConfig {
  if (tool.auth.type === 'access_token') {
    return {
      type: McpAuthType.ACCESS_TOKEN,
      accessToken: tool.auth.accessToken,
    };
  }
  return { type: McpAuthType.NONE };
}

const MANUAL = 'manual';

type EditorView = {
  entryKey: string | null;
  editing: AgentMcpTool | null;
};

type SourceEntry = {
  pluginId: string;
  source: AgentMcpToolSource;
};

type PluginAgentMcpDialogProps = {
  open: boolean;
  tools: AgentTool[];
  editing: AgentMcpTool | null | undefined;
  onToolsUpdate: (tools: AgentTool[]) => void;
  onClose: () => void;
  manual: ReactElement;
};
