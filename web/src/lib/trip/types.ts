/** Types for the trip planner: the logistics file, the rules the user sets, and what the engine returns. */

export interface TransfersAirport {
  name: string;
  lat: number;
  lon: number;
  timezone: string;
  country: string;
}

export interface TransfersRailHub {
  name: string;
  timezone: string;
}

export interface TransfersGateway {
  /** An airport code ("GVA") or a rail-hub key ("rail:nagano"). */
  from: string;
  kind: 'airport' | 'rail_hub';
  km: number;
  /** Free-flow car minutes: no traffic, no winter conditions. */
  drive_min: number;
  /** Null, or text for a human: a winter-closed pass, a re-timed last mile, a long snap. */
  check: string | null;
}

export interface TransfersResort {
  gateways: TransfersGateway[];
  notes: string[];
}

export interface TransfersFile {
  attribution: string[];
  fix_the_map: string;
  drive_min_is: string;
  rail_times_note: string;
  airports: Record<string, TransfersAirport>;
  rail_hubs: Record<string, TransfersRailHub>;
  origins: string[];
  resorts: Record<string, TransfersResort>;
}

export interface TripBuffers {
  /** Door to airport and airport to door. */
  homeToAirportMin: number;
  /** At the airport before take-off. */
  beforeDepartureMin: number;
  /** After landing: passport, bags, car pick-up. */
  afterLandingMin: number;
  /** Return: car drop-off and check-in before take-off. */
  beforeReturnFlightMin: number;
  /** Return: after landing, passport and bags. */
  afterReturnLandingMin: number;
  sleepMin: number;
  morningPrepMin: number;
  /** Last lift to the car. */
  leaveSlopeMin: number;
}

export interface TripRules {
  originAirports: string[];
  /** IANA zone of the origin; the two datetimes below are read in it. */
  originTz: string;
  originLabel: string;
  /** "YYYY-MM-DDTHH:mm" at the origin: the earliest you can leave work or home. */
  earliestDeparture: string;
  /** "YYYY-MM-DDTHH:mm" at the origin: the latest you may be back at the door. */
  latestReturn: string;
  buffers: TripBuffers;
  /** Longest drive from the gateway, in minutes, after the winter allowance. */
  maxDriveMin: number;
  winterDriveFactor: number;
  liftOpen: string;
  liftClose: string;
  /** The user's own flight minutes by gateway code. Empty means the assumptions table is used. */
  assumedFlightMin: Record<string, number>;
  /** Train minutes from Tokyo to each rail hub, typed by the user. Missing or null: not counted. */
  railMin: Record<string, number | null>;
  includeWinterFlaggedRoutes: boolean;
  /** Fewest ski days that make the trip worth taking. */
  minSkiDays: number;
}

export type VerdictCode =
  | 'ok'
  | 'winter-flag'
  | 'needs-rail'
  | 'drive-too-long'
  | 'return-empty'
  | 'too-few-days'
  | 'bad-rules'
  | 'no-airport-data';

export interface Window {
  /** Instants, UTC milliseconds. */
  fromMs: number;
  toMs: number;
  /** toMs minus fromMs, in minutes. Negative: how far the plan fails. */
  slackMin: number;
}

export interface MissedDay {
  date: string;
  shortByMin: number;
}

export interface GatewayPlan {
  gateway: string;
  /** The airport whose time zone and flights apply (Tokyo for a rail hub). */
  flightAirport: string;
  kind: 'airport' | 'rail_hub';
  km: number;
  driveFreeFlowMin: number;
  /** Drive with the winter allowance. */
  drivePlannedMin: number;
  railMin: number | null;
  /** Everything between landing and the resort: planned drive plus rail. */
  groundMin: number;
  flightMin: number | null;
  flightSource: 'you' | 'assumption' | 'estimate' | null;
  check: string | null;
  winterFlagged: boolean;
  feasible: boolean;
  code: VerdictCode;
  reason: string | null;
  gatewayTz: string;
  resortTz: string;
  skiDates: string[];
  liftHoursMax: number;
  nightsAway: number;
  /** Earliest possible arrival at the resort. */
  earliestArrivalMs: number | null;
  /** Take-off from the origin: earliest you can, and latest that still reaches the first ski morning. */
  outbound: Window | null;
  /** Latest the outbound flight may land, at the gateway. */
  outboundLandByMs: number | null;
  /** Take-off from the gateway: earliest that lets you ski the last day until the lifts close, and latest that gets you home in time. */
  ret: Window | null;
  /** Latest the return flight may land at the origin. */
  retLandByMs: number | null;
  /** Minutes from the last lift to take-off: slope exit, drive, car drop-off. Each minute earlier costs a lift minute. */
  liftEndBeforeTakeoffMin: number;
  /** Minutes of the return take-off window that fall between 06:00 and 22:00 at the gateway. */
  retDaytimeMin: number;
  /** Lift minutes left on the last ski day if you take off in daytime (the last one in the window, or the last 22:00 before it). */
  lastDaySkiMin: number;
  /** True when the return window has an hour or more of daytime and the last day keeps an hour or more of lifts. */
  daylightOk: boolean;
  missedDays: MissedDay[];
  /** Set when the last ski day is cut short by the return deadline: the lifts you can use end at liftEndMs. */
  partialLastDay: { date: string; liftEndMs: number } | null;
  cautions: string[];
}

export interface ResortPlan {
  id: string;
  fits: boolean;
  best: GatewayPlan | null;
  /** Every gateway that can reach the resort in the window, best first. */
  alternatives: GatewayPlan[];
  /** Every gateway considered, in the data's order. */
  all: GatewayPlan[];
  /** Why it does not fit (the most informative gateway reason); null when it fits. */
  reason: string | null;
  notes: string[];
}
