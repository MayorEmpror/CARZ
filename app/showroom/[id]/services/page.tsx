// Server component — this is what actually resolves at /showroom/[carId]/services.
// It does the two things Services.tsx (a client component) can't do itself:
//   1. Call requireUser(), which reads cookies/session server-side.
//   2. Read the route's `params` directly (no useParams() needed on the server).
// Both are then handed down to <Services /> as plain props.
//
// TODO: adjust the import path/shape below to match your real requireUser().
// Assumed here: an async function that reads the session and either returns
// the user or redirects/throws if there isn't one (hence no null-check for
// `user` below — if your version can return null instead, add a check and
// redirect to your sign-in page before rendering Services).
import { requireUser } from '@/lib/IAM/validators';
import { carDetails } from '@/lib/api/car';
import Services from './service';
import { parsePanelTab } from './tabs';

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export default async function ServicesPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();

  // Which panel to open. Read here, on the server, rather than with
  // useSearchParams() in the client component: reading search params client-side
  // opts this whole page into dynamic rendering behind a Suspense boundary,
  // which it doesn't otherwise need. The parent already awaits them.
  //
  // parsePanelTab validates rather than casting, so ?tab=hire (the primary way
  // into the hire flow, and therefore shared and bookmarked) survives a stale or
  // mistyped value by falling back to 'rental' instead of rendering a screen with
  // every panel hidden.
  //
  // Imported from ./tabs rather than ./service because service.tsx is a client
  // module — see the note in tabs.ts.
  const activeTab = parsePanelTab(sp.tab);

  // CarpoolPanel needs a human-readable name for this car ("Mazda CX-5") to
  // label its publish button. Fetched here rather than in the client panel so
  // it costs nothing extra on repeat renders, and a lookup failure degrades to
  // a generic label instead of failing the whole page — the rental UI below is
  // unrelated to this and should still render.
  let carLabel = `car #${id}`;
  try {
    const car = await carDetails(id);
    if (car?.make && car?.model) carLabel = `${car.make} ${car.model}`;
  } catch {
    // Keep the fallback label.
  }

  return (
    <Services
      customerId={String(user.user_id)}
      carId={id}
      carLabel={carLabel}
      initialTab={activeTab}
    />
  );
}