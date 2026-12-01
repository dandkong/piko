import type { ConversationId } from "@earendil-works/pi-durable";
import type { SqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite";

/** Read on the Harness line. Answer order, not input order, matters when queued inputs are steered. */
export async function latestSideChatReply(database: SqliteDatabase, id: ConversationId): Promise<string | null> {
  const row = await database.get<{ answer: number | null }>(`SELECT max(json_extract(record,'$.answer')) AS answer
    FROM submissions WHERE conversation_id=? AND status='done'
    AND json_extract(record,'$.type')='input'
    AND json_type(record,'$.requestId')='text' AND json_extract(record,'$.requestId') NOT GLOB 'piko:*'`, id);
  return row?.answer == null ? null : String(row.answer);
}
