import SharedTripClient from "./SharedTripClient";

export default async function SharedTripPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SharedTripClient token={token} />;
}
