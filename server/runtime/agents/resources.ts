import { agentMemoryPaths } from "../../workspace";
import { defineDoc, type ConversationId, type Tx } from "@earendil-works/pi-durable";

/** Prompt inputs only. These choices do not restrict file, network or credential access. */
export type AgentResourcePolicy = {
  guidance: boolean;
  /** Explicit guidance-file paths; not a second copy of their contents. */
  memory: string[];
  events?: string;
  /** Workspace skill index, an explicit name allowlist, or [] for no skills. */
  skills: "workspace" | string[];
};

export const NO_AGENT_RESOURCES: AgentResourcePolicy = {
  guidance: false, memory: [], skills: [],
};

export function workspaceAgentResources(workspace: string, assistantId?: string): AgentResourcePolicy {
  const paths = agentMemoryPaths(workspace, assistantId);
  return { guidance: true, memory: [paths.user, paths.memory], events: paths.events, skills: "workspace" };
}

/** AgentDoc remains the authority for model, cwd, instructions, extensions and tools. */
export const AgentResources = defineDoc<{ policy: AgentResourcePolicy | null }>({
  kind: "piko.agent-resources", version: 1, scope: "conversation", history: "latest", fork: "initial",
  checkpointWhen: () => false,
  initial: () => ({ policy: null }),
});

export async function setAgentResources(tx: Tx, child: ConversationId, policy: AgentResourcePolicy) {
  (await tx.doc(AgentResources, child)).policy = {
    ...policy, memory: [...policy.memory], skills: policy.skills === "workspace" ? "workspace" : [...policy.skills],
  };
}

/** Bootstrap missing policy metadata without replacing an agent's established choices. */
export async function initializeAgentResources(tx: Tx, child: ConversationId, policy: AgentResourcePolicy) {
  if (!(await tx.doc(AgentResources, child)).policy) await setAgentResources(tx, child, policy);
}
