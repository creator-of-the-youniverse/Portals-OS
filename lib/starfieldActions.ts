/**
 * lib/starfieldActions.ts
 *
 * Single shared action-definition and authorization source for both desktop
 * Starfield right-click context menus and mobile Stat Card three-dot menus.
 * Erasable TypeScript only.
 */

import type { ConstellationRecord, PublicStarDTO } from "./starfieldConstellations.ts";

export const MULTIVERSE_OBSERVATORY_URL = "https://creatoroftheyouniverse.itsyouonline.com";
export const MULTIVERSE_OBSERVATORY_ACTION_LABEL =
  "Open ItsYouOnline Multiverse Observatory";

export type StarActionId =
  | "add_to_constellation"
  | "remove_from_constellation"
  | "move_to_constellation"
  | "edit_star_details"
  | "edit_constellation"
  | "view_info"
  | "open_observatory"
  | "sign_in";

export type EmptySkyActionId =
  | "open_observatory"
  | "create_constellation"
  | "manage_collections"
  | "sign_in";

export interface StarContextAction {
  id: StarActionId;
  label: string;
  targets?: Array<{ id: string; name: string }>;
  allowCreateTarget?: boolean;
}

export interface EmptySkyContextAction {
  id: EmptySkyActionId;
  label: string;
}

export function buildStarContextActions(input: {
  star: PublicStarDTO;
  isSignedIn: boolean;
  currentConstellation: ConstellationRecord | null;
  allConstellations: readonly ConstellationRecord[];
}): StarContextAction[] {
  const { isSignedIn, currentConstellation, allConstellations } = input;
  const actions: StarContextAction[] = [];

  if (isSignedIn) {
    if (!currentConstellation) {
      actions.push({
        id: "add_to_constellation",
        label: "Add to constellation",
        targets: allConstellations.map((c) => ({
          id: c.id,
          name: c.name?.trim() || `Constellation (${c.starHandles.length})`,
        })),
        allowCreateTarget: true,
      });
    } else {
      const otherConstellations = allConstellations
        .filter((c) => c.id !== currentConstellation.id)
        .map((c) => ({
          id: c.id,
          name: c.name?.trim() || `Constellation (${c.starHandles.length})`,
        }));

      actions.push({
        id: "remove_from_constellation",
        label: "Remove from constellation",
      });
      actions.push({
        id: "move_to_constellation",
        label: "Move to another constellation",
        targets: otherConstellations,
        allowCreateTarget: true,
      });
      actions.push({
        id: "edit_constellation",
        label: "Edit & shape constellation",
      });
    }

    actions.push({
      id: "edit_star_details",
      label: "Edit star details",
    });
  }

  actions.push({
    id: "view_info",
    label: "View star information",
  });

  actions.push({
    id: "open_observatory",
    label: MULTIVERSE_OBSERVATORY_ACTION_LABEL,
  });

  if (!isSignedIn) {
    actions.push({
      id: "sign_in",
      label: "Sign in to organize constellations",
    });
  }

  return actions;
}

export function buildEmptySkyContextActions(input: {
  isSignedIn: boolean;
  constellationCount: number;
  collectionCount: number;
}): EmptySkyContextAction[] {
  const actions: EmptySkyContextAction[] = [
    {
      id: "open_observatory",
      label: MULTIVERSE_OBSERVATORY_ACTION_LABEL,
    },
  ];

  if (input.isSignedIn) {
    actions.push({
      id: "create_constellation",
      label: "Create constellation",
    });
    actions.push({
      id: "manage_collections",
      label: "Manage constellation collections",
    });
  } else {
    actions.push({
      id: "sign_in",
      label: "Sign in to create constellations",
    });
  }

  return actions;
}
