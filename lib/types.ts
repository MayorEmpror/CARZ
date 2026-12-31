import { Timestamp } from "next/dist/server/lib/cache-handlers/types";
import { Inter_Tight } from "next/font/google";

// Matches the shape returned by GET /api/cars
export interface Car {
  car_id: number;
  owner_id: number;
  make: string;
  model: string;
  year: number;
  price: string;
  status: string;
  rating: string;
  rating_count: number;
  image_url: string;
  model_path:string;
  body_type: string;
  fuel_type: string;
  transmission: string;
  created_at: Date; // was `Timestamp` — Postgres timestamps map to JS Date
}

export type Engine = {
  engine_id: number
  car_id: number

  // Identification
  engine_code: string | null
  engine_name: string | null
  manufacturer: string | null
  country_of_origin: string | null

  // Core specs
  engine_type: string | null
  cylinder_count: number | null
  cylinder_arrangement: string | null
  displacement_cc: number | null
  displacement_liters: number | null
  bore_mm: number | null
  stroke_mm: number | null
  compression_ratio: number | null

  // Valvetrain
  valve_mechanism: string | null
  valves_per_cylinder: number | null
  total_valves: number | null

  // Fuel & induction
  fuel_type: string | null
  fuel_delivery_system: string | null
  aspiration_type: string | null
  turbo_boost_pressure_bar: number | null
  fuel_tank_compatibility_l: number | null

  // Performance
  max_power_hp: number | null
  max_power_rpm: number | null
  max_torque_nm: number | null
  max_torque_rpm: number | null
  idle_rpm: number | null
  redline_rpm: number | null
  power_to_weight_ratio: number | null

  // Systems
  cooling_system: string | null
  ignition_system: string | null
  lubrication_system: string | null
  emission_standard: string | null
  start_stop_system: boolean | null

  // Hybrid / electric
  is_hybrid: boolean | null
  hybrid_system_type: string | null
  electric_motor_power_kw: number | null
  battery_capacity_kwh: number | null

  // Construction
  block_material: string | null
  head_material: string | null
  weight_kg: number | null

  // Installation
  engine_layout_position: string | null
  engine_orientation: string | null
  drive_type_compatibility: string | null
  transmission_compatibility: string | null

  // Fluids
  oil_capacity_liters: number | null
  oil_type_recommended: string | null
  coolant_capacity_liters: number | null

  // Lifecycle
  production_start_year: number | null
  production_end_year: number | null
  warranty_period_months: number | null

  // Metadata
  created_at: string
  updated_at: string

  // Model asset
  model_url: string | null
}

export type CarFilters = {
  rentalType: string;
  availableOnly: boolean;
  priceRange: [number, number];
  bodyTypes: string[];
  transmission: string;
  fuelTypes: string[];
  search: string;
};



export interface User{
  user_id  : number;
  full_name  : string;
  email      :  string;
  phone      :   string
  password_hash: Text
  role        :  string;
  created_at : Timestamp;
}



export  interface Car_Perf{
    performance_id : number;
    car_id : number;
    mileage : number;
    top_speed : number;
    acceleration_0_100 : number;    
    engine_power : number;          
    torque : number;                   
    fuel_efficiency : number;          
    created_at : Timestamp;
  }

export interface Named_Car_Perf extends Car_Perf{ 
   car_name : string;
   brand? : string;
}

export type CarDetails = Car & Car_Perf;


export interface Payment{
  payment_id :  number   ;                 
  rental_id   :  number   ;    
  purchase_id  :  number   ;   
  amount      :  number   ;    
  payment_method :  string   ; 
  payment_date   :  Date   ;
  status         :  string   ;
  transaction_ref:  string  ;
}

export type CreateRentalData = {
  customer_id: number;
  car_id: number;

  start_time: string;
  end_time: string;

  pickup_location: string;
  pickup_latitude: number;
  pickup_longitude: number;

  dropoff_location: string;
  dropoff_latitude: number;
  dropoff_longitude: number;

  distance_km: number;
  estimated_duration: number;

  base_price: number;
  distance_charge: number;
  service_fee: number;
  total_amount: number;
};

// ---------------------------------------------------------------------------
// Carpooling — see Database/carpool.sql for the schema and the reasoning
// behind the constraints. These types mirror the SQL column names exactly
// (snake_case, as returned by pg) so route handlers and the client can share
// them without a mapping layer.
// ---------------------------------------------------------------------------

/** Shape returned by GET/POST /api/carpool/routes. */
export interface CarpoolRoute {
  route_id: number;
  car_id: number;
  owner_id: number;

  origin_label: string;
  origin_latitude: string; // pg returns NUMERIC as a string
  origin_longitude: string;
  destination_label: string;
  destination_latitude: string;
  destination_longitude: string;

  depart_at: string;
  seats_total: number;
  seats_taken: number;
  price_per_seat: string;
  notes: string | null;
  status: 'open' | 'closed' | 'cancelled';
  created_at: string;

  // Joined for display only — not columns on carpool_routes.
  make?: string;
  model?: string;
  year?: number;
  /** Number of applications still awaiting the owner's decision. */
  pending_applications?: number;
  /** Set when the route already has an accepted driver (viewer-facing). */
  accepted_driver_name?: string | null;
}

/** Body accepted by POST /api/carpool/routes. */
export interface CreateCarpoolRouteData {
  car_id: number;
  origin_label: string;
  origin_latitude: number;
  origin_longitude: number;
  destination_label: string;
  destination_latitude: number;
  destination_longitude: number;
  depart_at: string;
  seats_total: number;
  price_per_seat: number;
  notes?: string;
}

/** One applicant, as returned inside GET /api/carpool/routes/[routeId]. */
export interface CarpoolApplication {
  application_id: number;
  route_id: number;
  driver_id: number;
  driver_name: string;
  driver_email: string;
  driver_phone: string | null;
  seats: number;
  message: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  created_at: string;
  decided_at: string | null;
}

// ---------------------------------------------------------------------------
// Driver hire — see Database/hire.sql. The mirror image of carpooling: here the
// CUSTOMER publishes an order and drivers compete for it, where carpooling has
// the car's owner publish a route and pick a passenger. Field names mirror the
// SQL columns (snake_case, as pg returns them) so handlers and the client share
// them without a mapping layer.
// ---------------------------------------------------------------------------

/** Shape returned by GET/POST /api/hire/orders. */
export interface HireOrder {
  order_id: number;
  customer_id: number;
  car_id?: number | null;

  pickup_label: string;
  // pg returns NUMERIC as a string, not a JS number.
  pickup_latitude: string;
  pickup_longitude: string;

  dropoff_label: string;
  dropoff_latitude: string;
  dropoff_longitude: string;

  depart_at: string;

  distance_km: string;
  duration_min: number;

  base_fare: string;
  distance_charge: string;
  service_fee: string;
  total_fare: string;

  notes: string | null;
  status: 'pending' | 'assigned' | 'cancelled' | 'completed';
  assigned_driver_id: number | null;
  assigned_at: string | null;
  created_at: string;

  // ── Joined for display only; not columns on hire_orders ──
  /** Requesting customer's name. Visible to drivers on an open order. */
  customer_name?: string;
  /** Name of the chosen driver, once the customer has picked one. */
  assigned_driver_name?: string | null;
  /** How many drivers have accepted so far. */
  offer_count?: number;
  /**
   * The signed-in driver's own response to this order, or null if they haven't
   * responded. Present on every order read by a driver; on a customer's read it
   * is always null because a customer can't respond to their own order.
   */
  my_offer_status?: 'accepted' | 'rejected' | 'withdrawn' | null;
}

/** Body accepted by POST /api/hire/orders. */
export interface CreateHireOrderData {
  pickup_label: string;
  pickup_latitude: number;
  pickup_longitude: number;
  dropoff_label: string;
  dropoff_latitude: number;
  dropoff_longitude: number;
  depart_at: string;
  distance_km: number;
  duration_min: number;
  notes?: string;
  car_id?: number | null;
}

/**
 * One driver's response to an order, as returned in the offers list.
 *
 * Driver contact details are exposed here because this list is only ever
 * readable by the customer who published the order — a driver looking at their
 * own order sees my_offer_status on the order instead, not this array.
 */
export interface HireOffer {
  offer_id: number;
  order_id: number;
  driver_id: number;
  driver_name: string;
  driver_email: string;
  driver_phone: string | null;
  status: 'accepted' | 'rejected' | 'withdrawn';
  created_at: string;
  decided_at: string | null;
}

/** A row from a driver's notification inbox (GET /api/hire/notifications). */
export interface DriverNotification {
  notification_id: number;
  driver_id: number;
  order_id: number;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;

  // ── The order this notification is about, joined in ──
  // Without these the dashboard would have to fetch each order separately just
  // to render a list item; the JOIN costs nothing extra on the same rows.
  pickup_label: string;
  dropoff_label: string;
  depart_at: string;
  distance_km: string;
  duration_min: number;
  total_fare: string;
  order_status: HireOrder['status'];
  customer_name: string;
  my_offer_status: 'accepted' | 'rejected' | 'withdrawn' | null;
}

/** The driver's dashboard payload: their inbox plus the unread badge count. */
export interface DriverInbox {
  notifications: DriverNotification[];
  unreadCount: number;
}

/**
 * A driver's service area — the onboarding record that makes them reachable by
 * the hire fan-out. One row per driver; its absence means "not onboarded", which
 * is why it is nullable everywhere it is returned (an un-onboarded driver is a
 * real, common state, not an error).
 *
 * Field names mirror the SQL columns (snake_case, as pg returns them). The
 * numerics come back as strings because they are NUMERIC columns.
 */
export interface DriverProfile {
  driver_id: number;
  home_label: string;
  home_latitude: string;
  home_longitude: string;
  service_radius_km: string;
  is_available: boolean;
  onboarded_via: 'self_serve' | 'admin' | 'seed';
  created_at: string;
  updated_at: string;
}

/** Body accepted by PUT /api/driver/profile. */
export interface UpsertDriverProfileData {
  home_label: string;
  home_latitude: number;
  home_longitude: number;
  service_radius_km: number;
  is_available?: boolean;
}

export type AddCarFormState = {
  owner_id: number;
  make: string;
  model: string;
  year: string;
  price: string;
  body_type: string;
  fuel_type: string;
  transmission: string;
  color?: string;
  description?: string;
};

export interface CustomRes {
  success : boolean;
  message : string;
  car_id? : number;
}


export interface AddCarFormData extends AddCarFormState{
   url: URL | string,
  

}

export interface AddPerfFormData{
    car_id : number;
    mileage : number;
    top_speed : number;
    acceleration_0_100 : number;    
    engine_power : number;          
    torque : number;                   
    fuel_efficiency : number;          

}

export type NavItem<T extends string = string> = {
  tab: T;
  label: string;
  icon: React.ElementType | string;
};

export interface Sales{
  purchase_id  : number;
  customer_id  :  number;
  car_id  :      number;
  purchase_date : Date;
  purchase_price : number;
  status  :      string;
  created_at :   Timestamp
}