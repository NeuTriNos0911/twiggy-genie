/**
 * Geospatial distance and simulated delivery ETA calculations.
 *
 * Assumptions (explicitly simulated; does NOT claim real-time traffic accuracy):
 * 1. Straight-line distance uses the Haversine great-circle formula (`EARTH_RADIUS_KM = 6371`).
 * 2. Urban road distance is approximated as `haversineKm * SIMULATED_ROAD_DETOUR_FACTOR` (`1.3`).
 * 3. Courier travel speed is simulated at a constant `SIMULATED_COURIER_SPEED_KMH` (`25 km/h`).
 * 4. `travelMinutes = ceil((roadDistanceKm / 25) * 60)`.
 * 5. Single-dish ETA = `dish.prepMinutes + travelMinutes`.
 * 6. Multi-dish cart/order preparation time uses the Parallel Kitchen Rule:
 *    `prepMinutes = max(item.prepMinutes)` across all items in the cart/order, so
 *    `orderEtaMinutes = max(item.prepMinutes) + travelMinutes`.
 */

export const EARTH_RADIUS_KM = 6371;
export const SIMULATED_ROAD_DETOUR_FACTOR = 1.3;
export const SIMULATED_COURIER_SPEED_KMH = 25;

export interface Coordinates {
  lat: number;
  lng: number;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineDistanceKm(from: Coordinates, to: Coordinates): number {
  if (from.lat === to.lat && from.lng === to.lng) {
    return 0;
  }

  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);

  const h = sinHalfLat * sinHalfLat + Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
  const clamped = Math.min(1, Math.max(0, h));

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(clamped));
}

export function roundDistanceKm(distanceKm: number): number {
  return Math.round(distanceKm * 100) / 100;
}

export function calculateTravelMinutes(from: Coordinates, to: Coordinates): number {
  const straightLineKm = haversineDistanceKm(from, to);
  if (straightLineKm <= 0) {
    return 0;
  }
  const simulatedRoadKm = straightLineKm * SIMULATED_ROAD_DETOUR_FACTOR;
  return Math.ceil((simulatedRoadKm / SIMULATED_COURIER_SPEED_KMH) * 60);
}

export function calculateDishEtaMinutes(prepMinutes: number, travelMinutes: number): number {
  if (!Number.isInteger(prepMinutes) || prepMinutes <= 0) {
    throw new RangeError("prepMinutes must be a positive integer.");
  }
  if (!Number.isInteger(travelMinutes) || travelMinutes < 0) {
    throw new RangeError("travelMinutes must be a non-negative integer.");
  }
  return prepMinutes + travelMinutes;
}

/**
 * Parallel Kitchen Preparation Aggregation Rule:
 * Dishes in a single restaurant order are prepared concurrently, so order prep time is bounded
 * by the longest-preparation dish (`max(prepMinutes)`).
 */
export function aggregateOrderPrepMinutes(itemPrepMinutes: readonly number[]): number {
  if (itemPrepMinutes.length === 0) {
    return 0;
  }
  let maxPrep = 0;
  for (const prep of itemPrepMinutes) {
    if (!Number.isInteger(prep) || prep <= 0) {
      throw new RangeError("Each item prepMinutes value must be a positive integer.");
    }
    if (prep > maxPrep) {
      maxPrep = prep;
    }
  }
  return maxPrep;
}
