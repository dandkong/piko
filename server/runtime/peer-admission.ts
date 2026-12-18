import { defineDocFamily, type Tx } from "@earendil-works/pi-durable";
import { PeerMessageRejected } from "../channels/peers/channel";

// Identity only, not a transcript or a second queue. Kept even if the recipient is removed.
const PeerAdmissions = defineDocFamily<{ fingerprint: string }, null>({
  kind: "piko.peer-admission", version: 1, scope: "session", family: true,
  checkpointWhen: () => false, initial: () => ({ fingerprint: "" }),
});

export class PeerAlreadyAccepted extends Error {}

export async function peerAdmission(tx: Tx, requestId: string, fingerprint: string) {
  const entry = await tx.doc(PeerAdmissions, requestId, null);
  if (entry.fingerprint && entry.fingerprint !== fingerprint)
    throw new PeerMessageRejected("Message identity already used with a different sender, recipient, context or text.");
  return entry;
}
