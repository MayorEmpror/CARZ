import LiveTripClient from "./LiveTripClient";

export default async function TripTrackingPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;
  const id = Number(orderId);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-red-400">
        Invalid trip ID.
      </div>
    );
  }

  return <LiveTripClient orderId={id} />;
}
