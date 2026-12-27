import {
  defineExtension,
  defineTool,
  ROOT_CONVERSATION_ID,
  type ConversationId,
  type Storage,
  type ToolExecutionResult,
  type Tx,
} from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { AssistantDefinitions } from "./assistants";
import { compareSearchHits, historyAroundPiMessage, inputsFromStorage, searchPiHistory, type SessionSearchHit } from "./pi-history";
import { postHistoryScope } from "./posts/documents";
import { sideChats } from "./side-chats";
import { isActiveChat } from "./subagents/delegations";

const SEARCH_LIMIT = 10;
const HISTORY_LIMIT = 10;

type SearchHit = SessionSearchHit & { conversationId: string };

function output(value: object): ToolExecutionResult {
  return { output: [{ type: "text", text: JSON.stringify(value) }] };
}

function failure(message: string): ToolExecutionResult {
  return { ...output({ status: "error", error: message }), isError: true };
}

/** Background research keeps its existing main-chat-only grant. */
async function searchScope(tx: Tx, caller: ConversationId): Promise<ConversationId[] | undefined> {
  if (!await isActiveChat(tx, caller)) {
    const grant = await postHistoryScope(tx, caller);
    return grant ? [grant.conversationId] : undefined;
  }
  const assistants = (await tx.doc(AssistantDefinitions)).items.filter(item => !item.deleting);
  const sides = (await sideChats(tx)).filter(item => item.archivedAt === null);
  return [ROOT_CONVERSATION_ID, ...assistants.map(item => item.conversationId as ConversationId),
    ...sides.map(item => Number(item.id) as ConversationId)];
}

export function createSessionSearchTools(storage: () => Storage) {
  const sessionsSearch = defineTool({
    name: "sessions_search",
    replay: "unsafe",
    description:
      "Search visible user and assistant messages across authorized local conversations. Tool output and attachment contents are not searched. Space-separated keywords match literally (any keyword); more distinct matches rank first, then newer messages. Chinese is not automatically segmented. Pass a result's conversationId and messageId to sessions_history.",
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 4096, description: "Space-separated keywords to search for." }),
    }, { additionalProperties: false }),
    execute: async (args, api, ctx) => {
      const query = args.query.trim();
      if (!query) return failure("query must not be empty.");
      try {
        return await api.commit(async tx => {
          const scope = await searchScope(tx, api.conversationId);
          if (!scope) return failure("Session search is not available in this conversation.");
          const hits: SearchHit[] = [];
          let truncated = false;
          for (const id of scope) {
            const inputs = await inputsFromStorage(storage(), id);
            const page = await searchPiHistory(tx, inputs, query, SEARCH_LIMIT, id);
            hits.push(...page.results.map(hit => ({ ...hit, conversationId: String(id) })));
            hits.sort(compareSearchHits);
            truncated ||= page.truncated || hits.length > SEARCH_LIMIT;
            hits.length = Math.min(hits.length, SEARCH_LIMIT);
          }
          return output({ results: hits.map(({ matchedTerms: _score, ...hit }) => hit), truncated });
        }, ctx);
      } catch {
        return failure("Could not search conversation history.");
      }
    },
  });

  const sessionsHistory = defineTool({
    name: "sessions_history",
    replay: "unsafe",
    description:
      "Read visible messages around an anchor. Pass the conversationId and messageId from sessions_search. To continue reading the same conversation, keep its conversationId and use a message ID from the returned messages.",
    parameters: Type.Object({
      conversationId: Type.String({ pattern: "^[1-9]\\d*$", description: "Conversation ID returned by sessions_search or sessions_history." }),
      messageId: Type.String({ pattern: "^[1-9]\\d*$", description: "Message ID returned by sessions_search or sessions_history." }),
    }, { additionalProperties: false }),
    execute: async (args, api, ctx) => {
      try {
        return await api.commit(async tx => {
          const caller = api.conversationId;
          const id = Number(args.conversationId) as ConversationId;
          const allowed = Number.isSafeInteger(id) && (await isActiveChat(tx, caller)
            ? await isActiveChat(tx, id)
            : (await postHistoryScope(tx, caller))?.conversationId === id);
          if (!allowed) return failure("Conversation not found or unavailable to this session.");
          const inputs = await inputsFromStorage(storage(), id);
          const history = await historyAroundPiMessage(tx, inputs, args.messageId, HISTORY_LIMIT, id);
          return history
            ? output({ conversationId: args.conversationId, messageId: args.messageId, ...history })
            : failure("Message not found in visible history for this conversation.");
        }, ctx);
      } catch {
        return failure("Could not read conversation history.");
      }
    },
  });

  return defineExtension({ name: "piko-session-search", tools: [sessionsSearch, sessionsHistory] });
}
