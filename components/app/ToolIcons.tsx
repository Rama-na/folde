import { FileDoc, FilePdf, Images, LockSimple, LockSimpleOpen, Scissors, SquaresFour, Stack } from "@phosphor-icons/react";
import type { Tool } from "@/lib/tools";

export const TOOL_ICONS: Record<Tool["id"], typeof Stack> = {
  merge: Stack,
  organise: SquaresFour,
  extract: Scissors,
  "from-images": FilePdf,
  "to-images": Images,
  "to-word": FileDoc,
  protect: LockSimple,
  unlock: LockSimpleOpen,
};
