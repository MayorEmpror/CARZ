"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import PriceRangeSlider from "@/components/PriceRangeSlider";
import { filtersToSearchParams, searchParamsToFilters } from "./carFilters";
import { CarFilters } from "@/lib/types";
import { MAX_PRICE, MIN_PRICE } from "./carFilterTypes";
import {
  CheckboxRow,
  CollapsibleSection,
  SegmentedControl,
  ToggleSwitch,
} from "./FilterPrimitives";
import { filter } from "motion/react-client";

const BODY_TYPES = [
  "Sedan",
  "SUV",
  "Hatchback",
  "Coupe",
  "Wagon",
  "Pickup",
  "Van",
  "Crossover",
];
const FUEL_TYPES = [
  "Petrol",
  "Diesel",
  "Hybrid",
  "Electric",
  "Hydrogen",
  "Other",
];

export const DEFAULT_FILTERS: CarFilters = {
  rentalType: "Any",
  availableOnly: false,
  priceRange: [MIN_PRICE, MAX_PRICE],
  bodyTypes: [],
  fuelTypes: [],
  transmission: "Any",
  search: "",
};

export default function FilterPanel() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab')
  const [filters, setFilters] = useState<CarFilters>(() =>
    searchParamsToFilters(Object.fromEntries(searchParams.entries())),
  );

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushToUrl = (next: CarFilters) => {
    const params = filtersToSearchParams(next);
    if (tab) {
      params.set('tab', tab)
    }
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const update = (patch: Partial<CarFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);

    // debounce so the slider doesn't push a URL update on every pixel of drag
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => pushToUrl(next), 300);
  };

  const toggleInArray = (key: "bodyTypes" | "fuelTypes", value: string) => {
    const set = new Set(filters[key]);
    set.has(value) ? set.delete(value) : set.add(value);
    update({ [key]: Array.from(set) } as Partial<CarFilters>);
  };

  const resetAll = () => {
    setFilters(DEFAULT_FILTERS);
    router.push(pathname, { scroll: false });
  };

  return (
    <aside className="w-64 shrink-0 border-r border-neutral-800 bg-neutral-950 px-4 py-4 overflow-scroll no-scrollbar">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Filter by</h2>
        <button
          onClick={resetAll}
          className="text-xs text-neutral-500 hover:text-neutral-300"
        >
          Reset all ✕
        </button>
      </div>

      <div className="border-b border-neutral-800 pb-3">
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-neutral-500">
          Search by name
        </div>
        <input
          type="search"
          value={filters.search}
          onChange={(e) => update({ search: e.target.value })}
          placeholder="Search cars by name…"
          className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-white placeholder-neutral-500 outline-none focus:border-neutral-600"
        />
      </div>

      <div className="border-b border-neutral-800 pb-3">
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-neutral-500">
          Rental type
        </div>
        <SegmentedControl
          options={["Any", "Per day", "Per hour"]}
          value={filters.rentalType}
          onChange={(v) => update({ rentalType: v })}
        />
      </div>

      <div className="flex items-center justify-between border-b border-neutral-800 py-3">
        <span className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">
          Available now only
        </span>
        <ToggleSwitch
          checked={filters.availableOnly}
          onChange={(v) => update({ availableOnly: v })}
        />
      </div>

      <div className="border-b border-neutral-800 py-3">
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-neutral-500">
          Price range
        </div>
        <PriceRangeSlider
          value={filters.priceRange}
          min={MIN_PRICE}
          max={MAX_PRICE}
          onChange={(range) => update({ priceRange: range })}
        />
      </div>

      <CollapsibleSection title="Car brand">
        <p className="text-sm text-neutral-500">All brands</p>
      </CollapsibleSection>

      <CollapsibleSection title="Car model & year">
        <p className="text-sm text-neutral-500">All models</p>
      </CollapsibleSection>

      <CollapsibleSection title="Body type" defaultOpen>
        <div className="grid grid-cols-2 gap-x-2">
          {BODY_TYPES.map((type) => (
            <CheckboxRow
              key={type}
              label={type}
              checked={filters.bodyTypes.includes(type)}
              onChange={() => toggleInArray("bodyTypes", type)}
            />
          ))}
        </div>
      </CollapsibleSection>

      <div className="border-b border-neutral-800 py-3">
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-neutral-500">
          Transmission
        </div>
        <SegmentedControl
          options={["Any", "Automatic", "Manual"]}
          value={filters.transmission}
          onChange={(v) => update({ transmission: v })}
        />
      </div>

      <CollapsibleSection title="Fuel type" defaultOpen>
        <div className="grid grid-cols-2 gap-x-2">
          {FUEL_TYPES.map((type) => (
            <CheckboxRow
              key={type}
              label={type}
              checked={filters.fuelTypes.includes(type)}
              onChange={() => toggleInArray("fuelTypes", type)}
            />
          ))}
        </div>
      </CollapsibleSection>
    </aside>
  );
}