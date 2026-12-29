// lib/carFilterTypes.ts
export type CarFilters = {
    rentalType: string;
    availableOnly: boolean;
    priceRange: [number, number];
    bodyTypes: string[];
    transmission: string;
    fuelTypes: string[];
    search: string;
  };
  
export const MIN_PRICE = 0;
export const MAX_PRICE = 3_500_000;

  export const DEFAULT_FILTERS: CarFilters = {
    rentalType: "Any",
    availableOnly: false,
    priceRange: [MIN_PRICE, MAX_PRICE],
    bodyTypes: [],
    fuelTypes: [],
    transmission: "Any",
    search: "",
  };