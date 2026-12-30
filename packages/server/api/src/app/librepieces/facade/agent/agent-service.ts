import { pluginAgents } from '../../plugin-host/agents'

export async function assertAgentsResolveInProject({ projectId, agentExternalIds }: { projectId: string, agentExternalIds: string[] }): Promise<void> {
    await pluginAgents.assertAgentsResolve({ projectId, agentExternalIds })
}
