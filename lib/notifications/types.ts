export type TripNotificationKind =
  | "trip_created"
  | "offer_request"
  | "offer_received"
  | "driver_assigned"
  | "trip_started"
  | "driver_nearby"
  | "trip_arrived"
  | "trip_completed"
  | "trip_cancelled"
  | "trip_rated"
  | "rental_hold_created"
  | "rental_confirmed"
  | "rental_reminder"
  | "rental_expired"
  | "rental_cancelled"
  | "sos_alert"
  | "test";

export type TripPhase =
  | "requested"
  | "assigned"
  | "en_route"
  | "arrived"
  | "completed"
  | "cancelled";

export interface TripNotificationRecord {
  id: number;
  user_id: number;
  order_id: number | null;
  rental_id: number | null;
  kind: TripNotificationKind | string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface TripEventRecord {
  id: number;
  order_id: number;
  actor_id: number | null;
  event_type: string;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export function deriveTripPhase(order: {
  status: string;
  started_at?: Date | string | null;
  driver_arrived_notified_at?: Date | string | null;
  completed_at?: Date | string | null;
  cancelled_at?: Date | string | null;
}): TripPhase {
  if (order.status === "cancelled" || order.cancelled_at) return "cancelled";
  if (order.status === "completed" || order.completed_at) return "completed";
  if (order.driver_arrived_notified_at) return "arrived";
  if (order.started_at) return "en_route";
  if (order.status === "assigned") return "assigned";
  return "requested";
}

export const TRIP_PHASE_STEPS: Array<{ key: TripPhase; label: string }> = [
  { key: "requested", label: "Requested" },
  { key: "assigned", label: "Assigned" },
  { key: "en_route", label: "En route" },
  { key: "arrived", label: "Arrived" },
  { key: "completed", label: "Completed" },
];

export function getNotificationTargetRoute(notification: {
  order_id?: number | null;
  rental_id?: number | null;
  kind?: string;
  data?: Record<string, unknown> | null;
}): string {
  const explicitRoute = notification.data?.route;
  if (typeof explicitRoute === "string" && explicitRoute.startsWith("/")) {
    return explicitRoute;
  }
  if (notification.kind === "offer_request") {
    return "/driver";
  }
  if (notification.order_id) {
    return `/trips/${notification.order_id}`;
  }
  if (
    notification.rental_id &&
    (notification.kind === "rental_hold_created" ||
      notification.kind === "rental_reminder")
  ) {
    return `/rentals/${notification.rental_id}/payment`;
  }
  if (notification.rental_id) {
    return "/trips";
  }
  return "/trips";
}
