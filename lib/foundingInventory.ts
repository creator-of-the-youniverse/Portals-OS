/**
 * lib/foundingInventory.ts
 *
 * Server-side seat accounting for the Founding generation (700 / 200 / 100).
 * Reads public.founding_tier_inventory_status (Migration 020).
 *
 * FAIL-CLOSED: if the inventory ledger is missing or unreadable, callers treat
 * the program as paused rather than selling uncapped seats.
 */

import {
  FOUNDING_PROGRAM,
  FOUNDING_TIER_KEYS,
  FOUNDING_TIER_SEAT_CAPS,
  type FoundingTierKey,
  getFoundingTierDisplay,
  isFoundingTierKey,
} from "./foundingTiersCatalog.ts";

export interface FoundingTierInventory {
  tier: FoundingTierKey;
  seatCap: number;
  seatsTaken: number;
  seatsHeld: number;
  /** seatCap - seatsTaken (seats not yet permanently claimed). */
  seatsRemaining: number;
  /** seatCap - seatsTaken - seatsHeld (seats purchasable right now). */
  seatsAvailableNow: number;
  soldOut: boolean;
}

export interface FoundingInventorySnapshot {
  totalSeats: number;
  totalTaken: number;
  totalRemaining: number;
  tiers: Record<FoundingTierKey, FoundingTierInventory>;
}

export class FoundingInventoryUnavailableError extends Error {
  readonly code = "INVENTORY_UNAVAILABLE";
  constructor(message: string = "Founding inventory ledger is unavailable.") {
    super(message);
    this.name = "FoundingInventoryUnavailableError";
  }
}

export class FoundingTierSoldOutError extends Error {
  readonly code = "CAPACITY_FULL";
  readonly tier: FoundingTierKey;
  readonly reason: "sold_out" | "all_held";
  constructor(tier: FoundingTierKey, reason: "sold_out" | "all_held") {
    const display = getFoundingTierDisplay(tier);
    super(
      reason === "sold_out"
        ? `All ${display.seatCap} ${display.name} places have been claimed.`
        : `Every remaining ${display.name} place is held in an active checkout. Please try again in a few minutes.`
    );
    this.name = "FoundingTierSoldOutError";
    this.tier = tier;
    this.reason = reason;
  }
}

const INVENTORY_SQL = `SELECT tier_key, seat_cap, seats_taken, seats_held
FROM public.founding_tier_inventory_status`;

function toInt(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Reads live inventory. Throws FoundingInventoryUnavailableError when the
 * ledger is missing, incomplete, or disagrees with the canonical seat caps.
 */
export async function readFoundingInventory(client: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<FoundingInventorySnapshot> {
  let rows: any[];
  try {
    const res = await client.query(INVENTORY_SQL);
    rows = Array.isArray(res?.rows) ? res.rows : [];
  } catch (err: any) {
    throw new FoundingInventoryUnavailableError(
      `Founding inventory ledger unreadable (${err?.code ?? "error"}): ${err?.message ?? err}`
    );
  }

  const tiers = {} as Record<FoundingTierKey, FoundingTierInventory>;
  for (const row of rows) {
    if (!isFoundingTierKey(row?.tier_key)) continue;
    const seatCap = toInt(row.seat_cap);
    const seatsTaken = toInt(row.seats_taken);
    const seatsHeld = toInt(row.seats_held);
    if (seatCap === null || seatsTaken === null || seatsHeld === null) {
      throw new FoundingInventoryUnavailableError(`Malformed inventory row for ${row.tier_key}.`);
    }
    if (seatCap !== FOUNDING_TIER_SEAT_CAPS[row.tier_key as FoundingTierKey]) {
      throw new FoundingInventoryUnavailableError(
        `Inventory seat cap mismatch for ${row.tier_key}: db=${seatCap}, canonical=${FOUNDING_TIER_SEAT_CAPS[row.tier_key as FoundingTierKey]}.`
      );
    }
    const seatsRemaining = Math.max(0, seatCap - seatsTaken);
    tiers[row.tier_key as FoundingTierKey] = {
      tier: row.tier_key,
      seatCap,
      seatsTaken,
      seatsHeld,
      seatsRemaining,
      seatsAvailableNow: Math.max(0, seatsRemaining - seatsHeld),
      soldOut: seatsRemaining === 0,
    };
  }

  for (const key of FOUNDING_TIER_KEYS) {
    if (!tiers[key]) {
      throw new FoundingInventoryUnavailableError(`Inventory row missing for ${key}.`);
    }
  }

  const totalTaken = FOUNDING_TIER_KEYS.reduce((sum, k) => sum + tiers[k].seatsTaken, 0);
  return {
    totalSeats: FOUNDING_PROGRAM.totalSeats,
    totalTaken,
    totalRemaining: Math.max(0, FOUNDING_PROGRAM.totalSeats - totalTaken),
    tiers,
  };
}

/**
 * Checkout gate. Must run inside the advisory-lock 500200 transaction.
 * Counts both permanent seats and unexpired checkout holds.
 */
export async function assertTierSeatPurchasable(client: any, tier: FoundingTierKey): Promise<FoundingTierInventory> {
  const snapshot = await readFoundingInventory(client);
  const inv = snapshot.tiers[tier];
  if (inv.soldOut) throw new FoundingTierSoldOutError(tier, "sold_out");
  if (inv.seatsAvailableNow <= 0) throw new FoundingTierSoldOutError(tier, "all_held");
  return inv;
}

/**
 * Fulfillment gate. The paying order already holds a seat, so only permanent
 * seats count here. Returns false when granting would exceed the cap.
 */
export async function hasPermanentSeatForFulfillment(client: any, tier: FoundingTierKey): Promise<boolean> {
  const snapshot = await readFoundingInventory(client);
  return snapshot.tiers[tier].seatsTaken < snapshot.tiers[tier].seatCap;
}
