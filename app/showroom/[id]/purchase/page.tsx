import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { carDetails } from "@/lib/api/car";
import { SkeletonImage } from "@/components/SkeletonImage";
import PurchasePanel from "./PurchasePanel";

export default async function Purchase({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const car = await carDetails(id);

  if (!car) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0d14] text-2xl text-white">
        Car not found
      </div>
    );
  }

  const {
    make,
    model,
    year,
    body_type,
    fuel_type,
    transmission,
    image_url,
    price,
    rating,
    rating_count,
    top_speed,
    acceleration_0_100,
    engine_power,
    torque,
    fuel_efficiency,
  } = car;

  const numericPrice = Math.round(Number(price) || 0);
  const descriptorParts = [year, body_type?.toLowerCase()].filter(Boolean).join(" ");
  const traitParts = [descriptorParts, fuel_type?.toLowerCase(), transmission?.toLowerCase()]
    .filter(Boolean)
    .join(", ");
  const reviewSummary =
    rating_count > 0
      ? `★ ${rating} (${rating_count.toLocaleString("en-US")} reviews).`
      : "No reviews yet.";
  const subtitle = traitParts ? `${traitParts}. ${reviewSummary}` : reviewSummary;

  const specs = [
    { label: "Top speed", value: top_speed != null ? `${top_speed} km/h` : "—" },
    { label: "0–100 km/h", value: acceleration_0_100 != null ? `${acceleration_0_100} s` : "—" },
    {
      label: "Power",
      value: engine_power != null ? `${Number(engine_power).toLocaleString("en-US")} hp` : "—",
    },
    {
      label: "Torque",
      value: torque != null ? `${Number(torque).toLocaleString("en-US")} Nm` : "—",
    },
    {
      label: "Fuel efficiency",
      value: fuel_efficiency != null ? `${fuel_efficiency} km/l` : "—",
    },
  ];

  return (
    <div className="min-h-screen bg-[#0b0d14] text-white">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <Link
          href="/showroom"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9fb2ff] transition hover:text-[#bccaff]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All cars
        </Link>

        <div className="mt-5 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)] lg:items-start">
          {/* Left column: title, image + View in 3D, specs bar, specialist callout */}
          <div className="space-y-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                {make} {model}
              </h1>
              <p className="mt-1.5 text-sm text-neutral-400">{subtitle}</p>
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#131620]">
              <SkeletonImage
                src={image_url}
                alt={`${make} ${model}`}
                containerClassName="aspect-[16/10] w-full"
                className="h-full w-full object-cover"
              />
              <Link
                href={`/showroom/${id}`}
                className="absolute bottom-4 right-4 rounded-lg border border-white/15 bg-[#0b0d14]/85 px-4 py-2 text-xs font-semibold text-white backdrop-blur transition hover:bg-[#1a1f2e]"
              >
                View in 3D
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-2xl border border-white/10 bg-[#131620] px-5 py-4 sm:grid-cols-5">
              {specs.map((s) => (
                <div key={s.label}>
                  <p className="text-lg font-semibold text-white">{s.value}</p>
                  <p className="text-[11px] text-neutral-400">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#131620] px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-white">Get it inspected before you buy</p>
                <p className="mt-0.5 text-xs text-neutral-400">
                  A specialist checks for current problems and likely future ones.
                </p>
              </div>
              <Link
                href={`/showroom/${id}/specialist`}
                className="shrink-0 rounded-xl border border-[#8ba3ff]/70 px-4 py-2.5 text-xs font-semibold text-[#bccaff] transition hover:bg-[#8ba3ff]/10"
              >
                Book inspection
              </Link>
            </div>
          </div>

          {/* Right column: reactive pricing, add-ons, financing terms, reserve */}
          <PurchasePanel basePrice={numericPrice} />
        </div>
      </div>
    </div>
  );
}
