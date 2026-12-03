import { defineDoc, defineDocFamily, ROOT_CONVERSATION_ID, type ConversationId, type Tx } from "@earendil-works/pi-durable";
import type { AssistantTask } from "../../../shared/tasks";

export type StoredTask = Omit<AssistantTask, "latest"> & {
  ownerConversationId: ConversationId;
};
/** once.at is an ISO 8601 instant. */
export const TaskDefinitions = defineDoc<{ tasks: StoredTask[] }>({
  kind: "piko.tasks",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  checkpointWhen: () => false,
  initial: () => ({ tasks: [] }),
});
export async function archiveTasksForOwner(tx: Tx, owner: ConversationId, now: number) {
  for (const task of (await tx.doc(TaskDefinitions, ROOT_CONVERSATION_ID)).tasks) {
    if (task.ownerConversationId !== owner || task.status === "archived") continue;
    task.status = "archived";
    task.updatedAt = now;
    task.nextDueAt = null;
  }
}
export type PendingTaskDeletion = {
  taskId: string;
  executionConversations: number[];
  requestId: string;
};
export const TaskDeletionState = defineDoc<{
  pending: PendingTaskDeletion[];
}>({
  kind: "piko.task-deletion",
  version: 1,
  scope: "session",
  checkpointWhen: () => false,
  initial: () => ({ pending: [] }),
});

export const Receipts = defineDocFamily<
  { hash: string; id: string; executionId: string | null },
  null
>({
  kind: "piko.task-command",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  family: true,
  checkpointWhen: () => false,
  initial: () => ({ hash: "", id: "", executionId: null }),
});
