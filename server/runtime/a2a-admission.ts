import { defineDocFamily, type Tx } from "@earendil-works/pi-durable";
import { A2ARejected } from "../channels/a2a/channel";

// Identity only, not a transcript or a second queue. Kept even if the recipient is removed.
const A2AAdmissions = defineDocFamily<{ fingerprint: string }, null>({
  kind: "piko.a2a-admission", version: 1, scope: "session", family: true,
  checkpointWhen: () => false, initial: () => ({ fingerprint: "" }),
});

export class A2AAlreadyAccepted extends Error {}

export async function a2aAdmission(tx: Tx, requestId: string, fingerprint: string) {
  const entry = await tx.doc(A2AAdmissions, requestId, null);
  if (entry.fingerprint && entry.fingerprint !== fingerprint)
    throw new A2ARejected("Message identity already used with a different sender, recipient, context or text.");
  return entry;
}
