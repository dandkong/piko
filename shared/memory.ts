/** Revisions cover the original Markdown, not the rendered presentation. */
export type MemoryDocument = { content: string; revision: string };
export type MemoryWrite = { content: string; baseRevision: string };
export type DailyPage = { items: { date: string; content: string }[]; nextBefore?: string };
