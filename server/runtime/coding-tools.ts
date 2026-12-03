import { CodingTools, createCodingTools } from "@earendil-works/pi-durable/tools";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import { logWarn } from "../logging";

export type CodingExtension = ReturnType<typeof createCodingTools>;

/**
 * `read` returns text or one image. With an image processor it orients, converts and shrinks images to the model's
 * image limits; without one, supported images within the inline limits still pass through as they are.
 */
export async function createPikoCodingTools(): Promise<CodingExtension> {
  try {
    return createCodingTools({ images: await createNodePiImages() });
  } catch {
    logWarn("images.processor.unavailable");
    return CodingTools;
  }
}

/** Memory review edits files directly; a shell is not needed to maintain Markdown files. */
export function curatorTools(coding: CodingExtension) {
  return (coding.tools ?? []).filter(tool => tool.name !== "bash");
}
