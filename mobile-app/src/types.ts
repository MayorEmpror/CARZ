export type UserRole = "customer" | "driver" | "owner";

export interface AppUser {
  user_id: number;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole | string;
  created_at?: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Car {
  car_id: number;
  owner_id: number;
  make: string;
  model: string;
  year: number | null;
  body_type: string | null;
  fuel_type: string | null;
  transmission: string | null;
  price: string | number;
  status: string;
  rating: number | string;
  rating_count: number;
  image_url: string | null;
  seats?: number | null;
  description?: string | null;
}

export type TripPhase =
  | "requested"
  | "assigned"
  | "en_route"
  | "arrived"
  | "completed"
  | "cancelled";

export interface TripCar {
  carId: number;
  make: string | null;
  model: string | null;
  year?: number | null;
  imageUrl: string | null;
  bodyType?: string | null;
  transmission?: string | null;
  fuelType?: string | null;
}

export interface TripSummary {
  orderId: number;
  status: string;
  phase: TripPhase;
  role: "customer" | "driver";
  pickupLabel: string;
  dropoffLabel: string;
  distanceKm: number;
  durationMin: number;
  totalFare: number;
  departAt?: string;
  ratingStars?: number | null;
  driverName?: string | null;
  customerName?: string | null;
  car?: TripCar | null;
}

export interface RentalSummary {
  rentalId: number;
  carId: number;
  make: string;
  model: string;
  year: number | null;
  imageUrl: string | null;
  startTime: string;
  endTime: string;
  totalAmount: number;
  status: string;
  pickupLocation: string | null;
  dropoffLocation: string | null;
}

export interface TripLocationUpdate {
  orderId: number;
  driverId: number;
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  recordedAt: string;
  remainingKm: number;
  etaMin: number;
  distanceTraveledKm?: number;
  avgSpeedKmh?: number | null;
  maxSpeedKmh?: number | null;
  phase?: TripPhase;
  milestone?: "driver_nearby" | "trip_arrived" | null;
}

export interface TripEvent {
  id: number;
  event_type: string;
  message: string;
  created_at: string;
}

export interface TripSnapshot {
  role: "customer" | "driver";
  phase: TripPhase;
  trip: {
    orderId: number;
    status: string;
    phase: TripPhase;
    customerName: string;
    customerPhone: string | null;
    driverId: number | null;
    driverName: string | null;
    driverPhone: string | null;
    car: TripCar | null;
    pickup: LatLng & { label: string };
    dropoff: LatLng & { label: string };
    distanceKm: number;
    durationMin: number;
    totalFare: number;
    shareToken: string | null;
    startedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    rating: { stars: number; comment: string | null; ratedAt: string | null } | null;
  };
  lastLocation: TripLocationUpdate | null;
  stats: {
    distanceTraveledKm: number;
    avgSpeedKmh: number | null;
    maxSpeedKmh: number | null;
    elapsedSec: number;
  };
  breadcrumbs: LatLng[];
  timeline: TripEvent[];
  remainingKm: number;
  etaMin: number;
}

export interface HireOrder {
  order_id: number;
  pickup_label: string;
  dropoff_label: string;
  distance_km: string;
  duration_min: number;
  total_fare: string;
  status: string;
  offer_count?: number;
  assigned_driver_id?: number | null;
  assigned_driver_name?: string | null;
}

export interface HireOffer {
  offer_id: number;
  driver_id: number;
  driver_name: string;
  driver_phone: string | null;
  status: string;
}

export interface DriverInboxItem {
  notification_id: number;
  order_id: number;
  title: string;
  body: string;
  read_at: string | null;
  pickup_label: string;
  dropoff_label: string;
  distance_km: string;
  duration_min: number;
  total_fare: string;
  order_status: string;
  customer_name: string;
  my_offer_status: string | null;
}

export interface TripNotification {
  id: number;
  order_id: number | null;
  rental_id: number | null;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}
