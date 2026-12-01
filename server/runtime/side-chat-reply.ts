import type { ConversationId } from "@earendil-works/pi-durable";
import type { SqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite";

import { BACKGROUND_REPORT_REQUEST_PREFIX } from "./input-origin";

/** A background report is hidden as input, but its completed answer belongs to the requesting chat. */
export function isChatReplyRequest(requestId: string): boolean {
  return !requestId.startsWith("piko:") || requestId.startsWith(BACKGROUND_REPORT_REQUEST_PREFIX);
}

/** Read on the Harness line. Answer order, not input order, matters when queued inputs are steered. */
export async function latestSideChatReply(database: SqliteDatabase, id: ConversationId): Promise<string | null> {
  const row = await database.get<{ answer: number | null }>(`SELECT max(json_extract(record,'$.answer')) AS answer
    FROM submissions WHERE conversation_id=? AND status='done'
    AND json_extract(record,'$.type')='input'
    AND json_type(record,'$.requestId')='text'
    AND (json_extract(record,'$.requestId') NOT GLOB 'piko:*'
      OR json_extract(record,'$.requestId') GLOB ?)`, id, `${BACKGROUND_REPORT_REQUEST_PREFIX}*`);
  return row?.answer == null ? null : String(row.answer);
}
