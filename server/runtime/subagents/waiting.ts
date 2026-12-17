import type { ConversationId, Cursor, Tx } from "@earendil-works/pi-durable";
import { BackgroundJob, JobControl, REPORTER_KIND, type ReporterInput } from "./documents";

/** Derive only live delegated work, not anchors or unrelated native tasks. */
export async function hasWaitingBackground(tx: Tx, owner: ConversationId): Promise<boolean> {
  let cursor: Cursor | undefined;
  do {
    const page = await tx.scanTasks({ conversationId: owner, kind: REPORTER_KIND, order: "descending" }, 100, cursor);
    for (const task of page.items) {
      if (task.state.status === "terminal") continue;
      const input = task.input as ReporterInput;
      if ((await tx.doc(BackgroundJob, input.child)).policy?.kind !== "delegation") continue;
      if ((await tx.doc(JobControl, input.child)).epoch === input.epoch) return true;
    }
    cursor = page.next;
  } while (cursor);
  return false;
}
