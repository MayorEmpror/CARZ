-- CARZ full schema: core tables + hire + carpool + driver profiles + the
-- Stripe payment-intent column.
--
-- This is the current database schema (generated from the running database).
-- scripts/migrate.mts applies it only when the core tables are absent, then
-- reapplies the idempotent feature files, so `pnpm run migrate` is safe to
-- run repeatedly. Do not edit the old schema.sql files; use this runner.

--
-- PostgreSQL database dump
--


-- Dumped from database version 18.4 (Debian 18.4-1.pgdg13+1)
-- Dumped by pg_dump version 18.4 (Debian 18.4-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET search_path TO public;
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: car_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.car_images (
    image_id integer NOT NULL,
    car_id integer NOT NULL,
    url text NOT NULL,
    angle character varying(50),
    preset character varying(50),
    width integer,
    height integer,
    created_at timestamp without time zone DEFAULT now()
);


--
-- Name: car_images_image_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.car_images_image_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: car_images_image_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.car_images_image_id_seq OWNED BY public.car_images.image_id;


--
-- Name: car_performance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.car_performance (
    performance_id integer NOT NULL,
    car_id integer NOT NULL,
    mileage numeric(6,2),
    top_speed integer,
    acceleration_0_100 numeric(4,2),
    engine_power integer,
    torque integer,
    fuel_efficiency numeric(5,2),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: car_performance_performance_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.car_performance_performance_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: car_performance_performance_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.car_performance_performance_id_seq OWNED BY public.car_performance.performance_id;


--
-- Name: carpool_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.carpool_applications (
    application_id integer NOT NULL,
    route_id integer NOT NULL,
    driver_id integer NOT NULL,
    seats integer DEFAULT 1 NOT NULL,
    message text,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    decided_at timestamp without time zone,
    CONSTRAINT carpool_applications_seats_check CHECK (((seats >= 1) AND (seats <= 8))),
    CONSTRAINT carpool_applications_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'accepted'::character varying, 'rejected'::character varying, 'withdrawn'::character varying])::text[])))
);


--
-- Name: carpool_applications_application_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.carpool_applications_application_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: carpool_applications_application_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.carpool_applications_application_id_seq OWNED BY public.carpool_applications.application_id;


--
-- Name: carpool_routes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.carpool_routes (
    route_id integer NOT NULL,
    car_id integer NOT NULL,
    owner_id integer NOT NULL,
    origin_label text NOT NULL,
    origin_latitude numeric(9,6) NOT NULL,
    origin_longitude numeric(9,6) NOT NULL,
    destination_label text NOT NULL,
    destination_latitude numeric(9,6) NOT NULL,
    destination_longitude numeric(9,6) NOT NULL,
    depart_at timestamp without time zone NOT NULL,
    seats_total integer NOT NULL,
    seats_taken integer DEFAULT 0 NOT NULL,
    price_per_seat numeric(10,2) NOT NULL,
    notes text,
    status character varying(20) DEFAULT 'open'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT carpool_routes_check CHECK (((seats_taken >= 0) AND (seats_taken <= seats_total))),
    CONSTRAINT carpool_routes_check1 CHECK ((NOT ((origin_latitude = destination_latitude) AND (origin_longitude = destination_longitude)))),
    CONSTRAINT carpool_routes_price_per_seat_check CHECK ((price_per_seat >= (0)::numeric)),
    CONSTRAINT carpool_routes_seats_total_check CHECK (((seats_total >= 1) AND (seats_total <= 8))),
    CONSTRAINT carpool_routes_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'closed'::character varying, 'cancelled'::character varying])::text[])))
);


--
-- Name: carpool_routes_route_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.carpool_routes_route_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: carpool_routes_route_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.carpool_routes_route_id_seq OWNED BY public.carpool_routes.route_id;


--
-- Name: cars; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cars (
    car_id integer NOT NULL,
    owner_id integer NOT NULL,
    make character varying(50) NOT NULL,
    model character varying(50) NOT NULL,
    year integer,
    body_type character varying(30),
    fuel_type character varying(30),
    transmission character varying(20),
    price numeric(12,2) NOT NULL,
    status character varying(20) DEFAULT 'available'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    rating numeric(2,1) DEFAULT 4.5,
    rating_count integer DEFAULT 0,
    image_url text,
    model_path text,
    CONSTRAINT cars_status_check CHECK (((status)::text = ANY ((ARRAY['available'::character varying, 'rented'::character varying, 'sold'::character varying])::text[])))
);


--
-- Name: cars_car_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cars_car_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cars_car_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cars_car_id_seq OWNED BY public.cars.car_id;


--
-- Name: conversation_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversation_members (
    conversation_id integer NOT NULL,
    user_id integer NOT NULL
);


--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    conversation_id integer NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    car_id integer,
    owner_id integer,
    customer_id integer
);


--
-- Name: conversations_conversation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.conversations_conversation_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: conversations_conversation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.conversations_conversation_id_seq OWNED BY public.conversations.conversation_id;


--
-- Name: driver_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.driver_notifications (
    notification_id integer NOT NULL,
    driver_id integer NOT NULL,
    order_id integer NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    read_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: driver_notifications_notification_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.driver_notifications_notification_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: driver_notifications_notification_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.driver_notifications_notification_id_seq OWNED BY public.driver_notifications.notification_id;


--
-- Name: driver_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.driver_profiles (
    driver_id integer NOT NULL,
    home_label text NOT NULL,
    home_latitude numeric(9,6) NOT NULL,
    home_longitude numeric(9,6) NOT NULL,
    service_radius_km numeric(6,1) DEFAULT 25.0 NOT NULL,
    is_available boolean DEFAULT true NOT NULL,
    onboarded_via character varying(20) DEFAULT 'self_serve'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT driver_profiles_home_latitude_check CHECK (((home_latitude >= ('-90'::integer)::numeric) AND (home_latitude <= (90)::numeric))),
    CONSTRAINT driver_profiles_home_longitude_check CHECK (((home_longitude >= ('-180'::integer)::numeric) AND (home_longitude <= (180)::numeric))),
    CONSTRAINT driver_profiles_onboarded_via_check CHECK (((onboarded_via)::text = ANY ((ARRAY['self_serve'::character varying, 'admin'::character varying, 'seed'::character varying])::text[]))),
    CONSTRAINT driver_profiles_service_radius_km_check CHECK (((service_radius_km > (0)::numeric) AND (service_radius_km <= (500)::numeric)))
);


--
-- Name: engine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.engine (
    engine_id integer NOT NULL,
    car_id integer NOT NULL,
    engine_code character varying(50),
    engine_name character varying(100),
    manufacturer character varying(100),
    country_of_origin character varying(100),
    engine_type character varying(50),
    cylinder_count smallint,
    cylinder_arrangement character varying(50),
    displacement_cc integer,
    displacement_liters numeric(4,2),
    bore_mm numeric(6,2),
    stroke_mm numeric(6,2),
    compression_ratio numeric(4,2),
    valve_mechanism character varying(20),
    valves_per_cylinder smallint,
    total_valves smallint,
    fuel_type character varying(30),
    fuel_delivery_system character varying(50),
    aspiration_type character varying(30),
    turbo_boost_pressure_bar numeric(4,2),
    fuel_tank_compatibility_l numeric(6,2),
    max_power_hp numeric(6,2),
    max_power_rpm integer,
    max_torque_nm numeric(7,2),
    max_torque_rpm integer,
    idle_rpm integer,
    redline_rpm integer,
    power_to_weight_ratio numeric(6,3),
    cooling_system character varying(50),
    ignition_system character varying(50),
    lubrication_system character varying(50),
    emission_standard character varying(30),
    start_stop_system boolean DEFAULT false,
    is_hybrid boolean DEFAULT false,
    hybrid_system_type character varying(50),
    electric_motor_power_kw numeric(6,2),
    battery_capacity_kwh numeric(6,2),
    block_material character varying(50),
    head_material character varying(50),
    weight_kg numeric(6,2),
    engine_layout_position character varying(30),
    engine_orientation character varying(30),
    drive_type_compatibility character varying(30),
    transmission_compatibility character varying(100),
    oil_capacity_liters numeric(4,2),
    oil_type_recommended character varying(50),
    coolant_capacity_liters numeric(4,2),
    production_start_year smallint,
    production_end_year smallint,
    warranty_period_months smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: engine_engine_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.engine_engine_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: engine_engine_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.engine_engine_id_seq OWNED BY public.engine.engine_id;


--
-- Name: hire_offers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hire_offers (
    offer_id integer NOT NULL,
    order_id integer NOT NULL,
    driver_id integer NOT NULL,
    status character varying(20) DEFAULT 'accepted'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    decided_at timestamp without time zone,
    CONSTRAINT hire_offers_status_check CHECK (((status)::text = ANY ((ARRAY['accepted'::character varying, 'rejected'::character varying, 'withdrawn'::character varying])::text[])))
);


--
-- Name: hire_offers_offer_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hire_offers_offer_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hire_offers_offer_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hire_offers_offer_id_seq OWNED BY public.hire_offers.offer_id;


--
-- Name: hire_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hire_orders (
    order_id integer NOT NULL,
    customer_id integer NOT NULL,
    pickup_label text NOT NULL,
    pickup_latitude numeric(9,6) NOT NULL,
    pickup_longitude numeric(9,6) NOT NULL,
    dropoff_label text NOT NULL,
    dropoff_latitude numeric(9,6) NOT NULL,
    dropoff_longitude numeric(9,6) NOT NULL,
    depart_at timestamp without time zone NOT NULL,
    distance_km numeric(8,2) NOT NULL,
    duration_min integer NOT NULL,
    base_fare numeric(10,2) NOT NULL,
    distance_charge numeric(10,2) NOT NULL,
    service_fee numeric(10,2) NOT NULL,
    total_fare numeric(10,2) NOT NULL,
    notes text,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    assigned_driver_id integer,
    assigned_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT hire_orders_base_fare_check CHECK ((base_fare >= (0)::numeric)),
    CONSTRAINT hire_orders_check CHECK ((NOT ((pickup_latitude = dropoff_latitude) AND (pickup_longitude = dropoff_longitude)))),
    CONSTRAINT hire_orders_check1 CHECK ((abs((((base_fare + distance_charge) + service_fee) - total_fare)) < 0.01)),
    CONSTRAINT hire_orders_distance_charge_check CHECK ((distance_charge >= (0)::numeric)),
    CONSTRAINT hire_orders_distance_km_check CHECK ((distance_km > (0)::numeric)),
    CONSTRAINT hire_orders_duration_min_check CHECK ((duration_min > 0)),
    CONSTRAINT hire_orders_service_fee_check CHECK ((service_fee >= (0)::numeric)),
    CONSTRAINT hire_orders_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'assigned'::character varying, 'cancelled'::character varying, 'completed'::character varying])::text[]))),
    CONSTRAINT hire_orders_total_fare_check CHECK ((total_fare >= (0)::numeric))
);


--
-- Name: hire_orders_order_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hire_orders_order_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hire_orders_order_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hire_orders_order_id_seq OWNED BY public.hire_orders.order_id;


--
-- Name: message_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_reads (
    message_id integer NOT NULL,
    user_id integer NOT NULL,
    read_at timestamp without time zone DEFAULT now()
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    message_id integer NOT NULL,
    conversation_id integer,
    sender_id integer,
    content text NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    edited boolean DEFAULT false
);


--
-- Name: messages_message_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.messages_message_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: messages_message_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.messages_message_id_seq OWNED BY public.messages.message_id;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    payment_id integer NOT NULL,
    rental_id integer,
    purchase_id integer,
    amount numeric(12,2) NOT NULL,
    payment_method character varying(30),
    payment_date timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    status character varying(20) DEFAULT 'pending'::character varying,
    transaction_ref character varying(100),
    CONSTRAINT payments_check CHECK ((((rental_id IS NOT NULL) AND (purchase_id IS NULL)) OR ((rental_id IS NULL) AND (purchase_id IS NOT NULL)))),
    CONSTRAINT payments_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'paid'::character varying, 'failed'::character varying])::text[])))
);


--
-- Name: payments_payment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payments_payment_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payments_payment_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payments_payment_id_seq OWNED BY public.payments.payment_id;


--
-- Name: purchases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchases (
    purchase_id integer NOT NULL,
    customer_id integer NOT NULL,
    car_id integer NOT NULL,
    purchase_date date NOT NULL,
    purchase_price numeric(12,2) NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT purchases_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'completed'::character varying, 'cancelled'::character varying])::text[])))
);


--
-- Name: purchases_purchase_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.purchases_purchase_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: purchases_purchase_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.purchases_purchase_id_seq OWNED BY public.purchases.purchase_id;


--
-- Name: rentals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rentals (
    rental_id integer NOT NULL,
    customer_id integer NOT NULL,
    car_id integer NOT NULL,
    start_time timestamp without time zone CONSTRAINT rentals_start_date_not_null NOT NULL,
    end_time timestamp without time zone CONSTRAINT rentals_end_date_not_null NOT NULL,
    total_amount numeric(12,2) DEFAULT 0,
    status character varying(20) DEFAULT 'active'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    pickup_location text,
    pickup_latitude numeric(10,7),
    pickup_longitude numeric(10,7),
    dropoff_location text,
    dropoff_latitude numeric(10,7),
    dropoff_longitude numeric(10,7),
    distance_km numeric(10,2),
    estimated_duration integer,
    base_price numeric(12,2),
    distance_charge numeric(12,2),
    service_fee numeric(12,2),
    hold_expires_at timestamp with time zone,
    confirmed_at timestamp without time zone,
    stripe_payment_intent_id text,
    CONSTRAINT rentals_amount_check CHECK ((total_amount >= (0)::numeric)),
    CONSTRAINT rentals_date_check CHECK ((end_time > start_time)),
    CONSTRAINT rentals_distance_check CHECK (((distance_km IS NULL) OR (distance_km >= (0)::numeric))),
    CONSTRAINT rentals_dropoff_lat_check CHECK (((dropoff_latitude IS NULL) OR ((dropoff_latitude >= ('-90'::integer)::numeric) AND (dropoff_latitude <= (90)::numeric)))),
    CONSTRAINT rentals_dropoff_lng_check CHECK (((dropoff_longitude IS NULL) OR ((dropoff_longitude >= ('-180'::integer)::numeric) AND (dropoff_longitude <= (180)::numeric)))),
    CONSTRAINT rentals_pickup_lat_check CHECK (((pickup_latitude IS NULL) OR ((pickup_latitude >= ('-90'::integer)::numeric) AND (pickup_latitude <= (90)::numeric)))),
    CONSTRAINT rentals_pickup_lng_check CHECK (((pickup_longitude IS NULL) OR ((pickup_longitude >= ('-180'::integer)::numeric) AND (pickup_longitude <= (180)::numeric)))),
    CONSTRAINT rentals_status_check CHECK (((status)::text = ANY (ARRAY['pending'::text, 'confirmed'::text, 'payment_pending'::text, 'paid'::text, 'active'::text, 'completed'::text, 'cancelled'::text, 'expired'::text])))
);


--
-- Name: rentals_rental_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.rentals_rental_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: rentals_rental_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.rentals_rental_id_seq OWNED BY public.rentals.rental_id;


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    session_id uuid NOT NULL,
    user_id integer NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    user_id integer NOT NULL,
    full_name character varying(100) NOT NULL,
    email character varying(100) NOT NULL,
    phone character varying(20),
    password_hash text NOT NULL,
    role character varying(20) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY (ARRAY['customer'::text, 'driver'::text, 'owner'::text])))
);


--
-- Name: users_user_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_user_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_user_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_user_id_seq OWNED BY public.users.user_id;


--
-- Name: car_images image_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_images ALTER COLUMN image_id SET DEFAULT nextval('public.car_images_image_id_seq'::regclass);


--
-- Name: car_performance performance_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_performance ALTER COLUMN performance_id SET DEFAULT nextval('public.car_performance_performance_id_seq'::regclass);


--
-- Name: carpool_applications application_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_applications ALTER COLUMN application_id SET DEFAULT nextval('public.carpool_applications_application_id_seq'::regclass);


--
-- Name: carpool_routes route_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_routes ALTER COLUMN route_id SET DEFAULT nextval('public.carpool_routes_route_id_seq'::regclass);


--
-- Name: cars car_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cars ALTER COLUMN car_id SET DEFAULT nextval('public.cars_car_id_seq'::regclass);


--
-- Name: conversations conversation_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations ALTER COLUMN conversation_id SET DEFAULT nextval('public.conversations_conversation_id_seq'::regclass);


--
-- Name: driver_notifications notification_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driver_notifications ALTER COLUMN notification_id SET DEFAULT nextval('public.driver_notifications_notification_id_seq'::regclass);


--
-- Name: engine engine_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.engine ALTER COLUMN engine_id SET DEFAULT nextval('public.engine_engine_id_seq'::regclass);


--
-- Name: hire_offers offer_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_offers ALTER COLUMN offer_id SET DEFAULT nextval('public.hire_offers_offer_id_seq'::regclass);


--
-- Name: hire_orders order_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_orders ALTER COLUMN order_id SET DEFAULT nextval('public.hire_orders_order_id_seq'::regclass);


--
-- Name: messages message_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages ALTER COLUMN message_id SET DEFAULT nextval('public.messages_message_id_seq'::regclass);


--
-- Name: payments payment_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments ALTER COLUMN payment_id SET DEFAULT nextval('public.payments_payment_id_seq'::regclass);


--
-- Name: purchases purchase_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchases ALTER COLUMN purchase_id SET DEFAULT nextval('public.purchases_purchase_id_seq'::regclass);


--
-- Name: rentals rental_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rentals ALTER COLUMN rental_id SET DEFAULT nextval('public.rentals_rental_id_seq'::regclass);


--
-- Name: users user_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN user_id SET DEFAULT nextval('public.users_user_id_seq'::regclass);


--
-- Name: car_images car_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_images
    ADD CONSTRAINT car_images_pkey PRIMARY KEY (image_id);


--
-- Name: car_performance car_performance_car_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_performance
    ADD CONSTRAINT car_performance_car_id_key UNIQUE (car_id);


--
-- Name: car_performance car_performance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_performance
    ADD CONSTRAINT car_performance_pkey PRIMARY KEY (performance_id);


--
-- Name: carpool_applications carpool_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_applications
    ADD CONSTRAINT carpool_applications_pkey PRIMARY KEY (application_id);


--
-- Name: carpool_applications carpool_applications_route_id_driver_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_applications
    ADD CONSTRAINT carpool_applications_route_id_driver_id_key UNIQUE (route_id, driver_id);


--
-- Name: carpool_routes carpool_routes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_routes
    ADD CONSTRAINT carpool_routes_pkey PRIMARY KEY (route_id);


--
-- Name: cars cars_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cars
    ADD CONSTRAINT cars_pkey PRIMARY KEY (car_id);


--
-- Name: conversation_members conversation_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversation_members
    ADD CONSTRAINT conversation_members_pkey PRIMARY KEY (conversation_id, user_id);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (conversation_id);


--
-- Name: driver_notifications driver_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driver_notifications
    ADD CONSTRAINT driver_notifications_pkey PRIMARY KEY (notification_id);


--
-- Name: driver_profiles driver_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driver_profiles
    ADD CONSTRAINT driver_profiles_pkey PRIMARY KEY (driver_id);


--
-- Name: engine engine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.engine
    ADD CONSTRAINT engine_pkey PRIMARY KEY (engine_id);


--
-- Name: hire_offers hire_offers_order_id_driver_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_offers
    ADD CONSTRAINT hire_offers_order_id_driver_id_key UNIQUE (order_id, driver_id);


--
-- Name: hire_offers hire_offers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_offers
    ADD CONSTRAINT hire_offers_pkey PRIMARY KEY (offer_id);


--
-- Name: hire_orders hire_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_orders
    ADD CONSTRAINT hire_orders_pkey PRIMARY KEY (order_id);


--
-- Name: message_reads message_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_pkey PRIMARY KEY (message_id, user_id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (message_id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (payment_id);


--
-- Name: payments payments_transaction_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_transaction_ref_key UNIQUE (transaction_ref);


--
-- Name: purchases purchases_car_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchases
    ADD CONSTRAINT purchases_car_id_key UNIQUE (car_id);


--
-- Name: purchases purchases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchases
    ADD CONSTRAINT purchases_pkey PRIMARY KEY (purchase_id);


--
-- Name: rentals rentals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rentals
    ADD CONSTRAINT rentals_pkey PRIMARY KEY (rental_id);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (session_id);


--
-- Name: users users_email_role_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_role_key UNIQUE (email, role);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- Name: carpool_applications_driver_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX carpool_applications_driver_idx ON public.carpool_applications USING btree (driver_id);


--
-- Name: carpool_applications_route_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX carpool_applications_route_idx ON public.carpool_applications USING btree (route_id);


--
-- Name: carpool_one_accepted_per_route; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX carpool_one_accepted_per_route ON public.carpool_applications USING btree (route_id) WHERE ((status)::text = 'accepted'::text);


--
-- Name: carpool_routes_car_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX carpool_routes_car_idx ON public.carpool_routes USING btree (car_id);


--
-- Name: carpool_routes_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX carpool_routes_open_idx ON public.carpool_routes USING btree (depart_at) WHERE ((status)::text = 'open'::text);


--
-- Name: carpool_routes_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX carpool_routes_owner_idx ON public.carpool_routes USING btree (owner_id);


--
-- Name: driver_notifications_driver_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX driver_notifications_driver_idx ON public.driver_notifications USING btree (driver_id, created_at DESC);


--
-- Name: driver_notifications_once_per_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX driver_notifications_once_per_order ON public.driver_notifications USING btree (driver_id, order_id);


--
-- Name: driver_notifications_unread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX driver_notifications_unread_idx ON public.driver_notifications USING btree (driver_id) WHERE (read_at IS NULL);


--
-- Name: driver_profiles_available_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX driver_profiles_available_idx ON public.driver_profiles USING btree (is_available) WHERE is_available;


--
-- Name: hire_offers_accepted_per_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hire_offers_accepted_per_order_idx ON public.hire_offers USING btree (order_id) WHERE ((status)::text = 'accepted'::text);


--
-- Name: hire_offers_driver_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hire_offers_driver_idx ON public.hire_offers USING btree (driver_id);


--
-- Name: hire_offers_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hire_offers_order_idx ON public.hire_offers USING btree (order_id);


--
-- Name: hire_orders_customer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hire_orders_customer_idx ON public.hire_orders USING btree (customer_id);


--
-- Name: hire_orders_driver_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hire_orders_driver_idx ON public.hire_orders USING btree (assigned_driver_id);


--
-- Name: hire_orders_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hire_orders_pending_idx ON public.hire_orders USING btree (created_at DESC) WHERE ((status)::text = 'pending'::text);


--
-- Name: idx_engine_car_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_engine_car_id ON public.engine USING btree (car_id);


--
-- Name: idx_engine_fuel_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_engine_fuel_type ON public.engine USING btree (fuel_type);


--
-- Name: idx_engine_manufacturer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_engine_manufacturer ON public.engine USING btree (manufacturer);


--
-- Name: idx_users_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_email ON public.users USING btree (email);


--
-- Name: engine trg_engine_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_engine_updated_at BEFORE UPDATE ON public.engine FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: car_images car_images_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_images
    ADD CONSTRAINT car_images_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id) ON DELETE CASCADE;


--
-- Name: car_performance car_performance_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.car_performance
    ADD CONSTRAINT car_performance_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id);


--
-- Name: carpool_applications carpool_applications_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_applications
    ADD CONSTRAINT carpool_applications_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: carpool_applications carpool_applications_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_applications
    ADD CONSTRAINT carpool_applications_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.carpool_routes(route_id) ON DELETE CASCADE;


--
-- Name: carpool_routes carpool_routes_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_routes
    ADD CONSTRAINT carpool_routes_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id) ON DELETE CASCADE;


--
-- Name: carpool_routes carpool_routes_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carpool_routes
    ADD CONSTRAINT carpool_routes_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: cars cars_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cars
    ADD CONSTRAINT cars_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(user_id);


--
-- Name: conversation_members conversation_members_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversation_members
    ADD CONSTRAINT conversation_members_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(conversation_id) ON DELETE CASCADE;


--
-- Name: conversation_members conversation_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversation_members
    ADD CONSTRAINT conversation_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: conversations conversations_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id);


--
-- Name: conversations conversations_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.users(user_id);


--
-- Name: conversations conversations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(user_id);


--
-- Name: driver_notifications driver_notifications_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driver_notifications
    ADD CONSTRAINT driver_notifications_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: driver_notifications driver_notifications_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driver_notifications
    ADD CONSTRAINT driver_notifications_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.hire_orders(order_id) ON DELETE CASCADE;


--
-- Name: driver_profiles driver_profiles_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driver_profiles
    ADD CONSTRAINT driver_profiles_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: engine engine_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.engine
    ADD CONSTRAINT engine_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id) ON DELETE CASCADE;


--
-- Name: hire_offers hire_offers_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_offers
    ADD CONSTRAINT hire_offers_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: hire_offers hire_offers_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_offers
    ADD CONSTRAINT hire_offers_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.hire_orders(order_id) ON DELETE CASCADE;


--
-- Name: hire_orders hire_orders_assigned_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_orders
    ADD CONSTRAINT hire_orders_assigned_driver_id_fkey FOREIGN KEY (assigned_driver_id) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: hire_orders hire_orders_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hire_orders
    ADD CONSTRAINT hire_orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: message_reads message_reads_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(message_id) ON DELETE CASCADE;


--
-- Name: message_reads message_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- Name: messages messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(conversation_id) ON DELETE CASCADE;


--
-- Name: messages messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(user_id);


--
-- Name: payments payments_purchase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES public.purchases(purchase_id);


--
-- Name: payments payments_rental_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_rental_id_fkey FOREIGN KEY (rental_id) REFERENCES public.rentals(rental_id);


--
-- Name: purchases purchases_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchases
    ADD CONSTRAINT purchases_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id);


--
-- Name: purchases purchases_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchases
    ADD CONSTRAINT purchases_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.users(user_id);


--
-- Name: rentals rentals_car_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rentals
    ADD CONSTRAINT rentals_car_id_fkey FOREIGN KEY (car_id) REFERENCES public.cars(car_id);


--
-- Name: rentals rentals_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rentals
    ADD CONSTRAINT rentals_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.users(user_id);


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


