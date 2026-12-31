import { carDetails } from "@/lib/api/car";
import CarHeader from "../CarHeader";
import CostEstimator from "./CostEstimator";
import { SpecialistAnalysisProvider } from "@/components/specialist/SpecialistAnalysisProvider";
import DamageDetectionPanel from "@/components/specialist/DamageDetectionPanel";
import { getCurrentUser } from "@/lib/IAM/session";
import { getAnalysisQuota } from "@/lib/specialist/credits";
import { SPECIALISTS } from "@/lib/specialist/roster";

export default async function CarDetails({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const carperf = await carDetails(id);
  if (!carperf) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0B10] text-2xl text-white">
        Car not found
      </div>
    );
  }

  const {
    make,
    model,
    price,
    rating,
    rating_count,
    top_speed,
    acceleration_0_100,
    engine_power,
    torque,
    fuel_efficiency,
    model_path,
  } = carperf;

  const carId = Number(id);
  const user = await getCurrentUser();
  const quota = user
    ? await getAnalysisQuota(user.user_id)
    : { plan: "free" as const, credits: 0, resetAt: null };

  return (
    <SpecialistAnalysisProvider
      carId={carId}
      userId={user?.user_id ?? null}
      userName={user?.full_name ?? null}
      initialPlan={quota.plan}
      initialCredits={quota.credits}
      initialResetAt={quota.resetAt}
    >
      <div className="flex min-h-screen flex-col bg-[#0B0B10] text-white lg:h-screen lg:flex-row lg:overflow-hidden">
        <div className="relative min-h-[420px] flex-1 lg:min-h-0">
          <CarHeader model_path={model_path} id={id} mode="wireframe" />
        </div>

        <aside className="w-full shrink-0 space-y-5 overflow-y-auto border-t border-white/10 bg-[#0d1017]/95 p-4 backdrop-blur-md lg:w-[420px] lg:border-l lg:border-t-0 xl:w-[440px]">
          <DamageDetectionPanel carId={carId} carName={`${make} ${model}`} />

          <CostEstimator
            car={{
              make,
              model,
              price: Number(price),
              rating: Number(rating),
              rating_count,
              top_speed,
              acceleration_0_100,
              engine_power,
              torque,
              fuel_efficiency,
            }}
          />

          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-400">
              Specialists
            </h3>
            <div className="space-y-2.5">
              {SPECIALISTS.map((s) => (
                <div
                  key={s.name}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-3"
                >
                  <p className="text-sm font-medium text-white">{s.name}</p>
                  <p className="text-xs text-neutral-400">{s.role}</p>
                  <div className="mt-2 flex items-center justify-between text-xs text-neutral-300">
                    <span>★ {s.rating}</span>
                    <span>{s.rate}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </SpecialistAnalysisProvider>
  );
}
