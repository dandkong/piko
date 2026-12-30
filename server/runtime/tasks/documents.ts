import { defineDoc, defineDocFamily, ROOT_CONVERSATION_ID, type ConversationId, type Tx } from "@earendil-works/pi-durable";
import type { AssistantTask } from "../../../shared/tasks";

export type StoredTask = Omit<AssistantTask, "latest" | "owner"> & {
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
/** Call after erasing the assistant conversation and its execution children. */
export async function stageTasksForDeletedOwner(tx: Tx, owner: ConversationId) {
  const { tasks } = await tx.doc(TaskDefinitions, ROOT_CONVERSATION_ID);
  const removed = tasks.filter(task => task.ownerConversationId === owner);
  if (!removed.length) return;
  const remaining: StoredTask[] = JSON.parse(JSON.stringify(tasks.filter(task => task.ownerConversationId !== owner)));
  const pending = await tx.doc(TaskDeletionState);
  for (const task of removed) pending.pending.push({
    taskId: task.id, executionConversations: [], requestId: `piko:assistant-delete:${task.id}`,
  });
  await tx.retireDoc(TaskDefinitions, ROOT_CONVERSATION_ID);
  (await tx.doc(TaskDefinitions, ROOT_CONVERSATION_ID)).tasks = remaining;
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
