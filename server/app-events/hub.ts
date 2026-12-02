import type { AppEvent } from "../../shared/app-events";

export type AppEventSource = Pick<AppEventHub, "subscribe">;

/** Process-local delivery. Business services publish committed facts, not transport frames. */
export class AppEventHub {
  private readonly listeners = new Set<(event: AppEvent) => void>();

  subscribe(listener: (event: AppEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  publish = (event: AppEvent): void => {
    for (const listener of this.listeners) {
      try { listener(event); } catch {}
    }
  };

  close() { this.listeners.clear(); }
}
