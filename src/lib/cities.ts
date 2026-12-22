export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export interface CityMetadata {
  city: SupportedCity;
  lat: number;
  lng: number;
  defaultAddressLine: string;
}

/**
 * Documented city-center coordinates used when an evaluator profile omits explicit coordinates.
 * Consistent with REQUIREMENTS.md Section 9.
 */
export const CITY_METADATA: Record<SupportedCity, CityMetadata> = {
  Bengaluru: {
    city: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    defaultAddressLine: "Bengaluru Central (Simulated Delivery Location)",
  },
  Mumbai: {
    city: "Mumbai",
    lat: 19.076,
    lng: 72.8777,
    defaultAddressLine: "Mumbai Central (Simulated Delivery Location)",
  },
  Delhi: {
    city: "Delhi",
    lat: 28.6139,
    lng: 77.209,
    defaultAddressLine: "Delhi Central (Simulated Delivery Location)",
  },
  Hyderabad: {
    city: "Hyderabad",
    lat: 17.385,
    lng: 78.4867,
    defaultAddressLine: "Hyderabad Central (Simulated Delivery Location)",
  },
  Chennai: {
    city: "Chennai",
    lat: 13.0827,
    lng: 80.2707,
    defaultAddressLine: "Chennai Central (Simulated Delivery Location)",
  },
  Pune: {
    city: "Pune",
    lat: 18.5204,
    lng: 73.8567,
    defaultAddressLine: "Pune Central (Simulated Delivery Location)",
  },
};

const CITY_LOOKUP = new Map<string, SupportedCity>(
  SUPPORTED_CITIES.map((city) => [city.toLowerCase(), city]),
);

export function normalizeCity(raw: string): SupportedCity | null {
  const key = raw.trim().toLowerCase();
  return CITY_LOOKUP.get(key) ?? null;
}

export function getCityMetadata(city: SupportedCity): CityMetadata {
  return CITY_METADATA[city];
}
