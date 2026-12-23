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

/** One group in the origin list ("UK & Ireland", "Already there"). */
export interface OriginGroup {
  id: string;
  label: string;
}

interface OriginBase {
  id: string;
  label: string;
  group: string;
  country: string;
  /** IANA zone of the city (hand-set). */
  timezone: string;
}

/** A city you fly from. `airports[0]` is the main one; the engine takes the best of them for each gateway. */
export interface AirOrigin extends OriginBase {
  kind: 'air';
  airports: string[];
  /** Door to airport, minutes: an assumption the user can change. */
  homeToAirportMin: number;
  /** Gateways at this city's own airport: no flight, road rows only. */
  localGateways: string[];
}

export interface LocalStart {
  /** An airport code or a rail-hub key ("rail:nagano") that already has road rows. */
  code: string;
  kind: 'airport' | 'rail_hub';
  /** True for a train from Tokyo: the user types the minutes. */
  needsRailMinutes: boolean;
}

/** Somewhere you already are: you start at one of these gateways and only the road rows count. */
export interface LocalOrigin extends OriginBase {
  kind: 'local';
  starts: LocalStart[];
  homeToStartMin: number;
}

export type OriginInfo = AirOrigin | LocalOrigin;

/** One flight pair from `logistics/origins.json`: positional [km, min, basis, connection_likely] there. */
export interface FlightPair {
  km: number;
  /** Elapsed minutes, take-off to landing, one way. An estimate, a hand-set anchor or one published time; never a timetable for your dates. */
  min: number;
  basis: 'anchor' | 'estimate' | 'recorded';
  /** We GUESS a change of plane is needed. A rule of thumb, not schedule data. */
  connectionLikely: boolean;
}

export interface OriginsFile {
  notATimetable: string;
  attribution: string[];
  timezoneSource: string;
  groups: OriginGroup[];
  /** In the file's order (the display order inside each group). */
  origins: OriginInfo[];
  /** Origin airports only. Gateways are in transfers.json. */
  airports: Record<string, TransfersAirport>;
  /** flights[originAirport][gatewayAirport] */
  flights: Record<string, Record<string, FlightPair>>;
  connectionExtraMin: number;
  defaultHomeToAirportMin: number;
}

/** One listed nonstop, city to gateway airport. */
export interface NonstopListing {
  season: 'year-round' | 'winter' | 'seasonal-unconfirmed';
  airlines: string[];
  /** May be suspended: never treated as a nonstop. */
  check: boolean;
  note: string | null;
}

/** `logistics/routes.json`: what public airport articles list. Not a timetable. */
export interface RoutesFile {
  readOn: string;
  attribution: string;
  licence: string;
  /** Source page addresses by gateway airport. */
  sources: Record<string, string[]>;
  /** Gateway airport to the group the one-stop hubs are recorded for. */
  gatewayGroups: Record<string, string>;
  /** Gateways in Japan usually reached from Tokyo by domestic flight or train. */
  viaTokyo: string[];
  /** Listed flights inside Japan: domestic[gateway][Tokyo airport or New Chitose] = airlines. */
  domestic?: Record<string, Record<string, string[]>>;
  /** pairs[originId][gateway] */
  pairs: Record<string, Record<string, NonstopListing>>;
  /** hubs[originId][gatewayGroup] */
  hubs: Record<string, Record<string, string[]>>;
}

export interface TransfersFile {
  /** The nonstop list, when `logistics/routes.json` loaded. */
  routes?: RoutesFile | null;
  /** Many departure cities, when `logistics/origins.json` loaded. Absent: London from the built-in table only. */
  originsData?: OriginsFile | null;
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

/** What the user typed for ONE origin. Never applied to another origin. */
export interface OriginOverrides {
  assumedFlightMin: Record<string, number>;
  railMin: Record<string, number | null>;
  homeToAirportMin?: number;
  /** The drive limit chosen for this city, when it is not the default for its kind. */
  maxDriveMin?: number;
}

export interface TripRules {
  /** Key in `logistics/origins.json`. Absent: London from the built-in table. */
  originId?: string;
  /** 'local' = already there: only gateways in `localStarts` count, with no flight. */
  originKind?: 'air' | 'local';
  /** Gateways with no flight leg for this origin (a local origin's starts, or an air origin's own airport). */
  localStarts?: string[];
  /** Minutes before the road leg starts when you are already at a start (assumption, default 0). */
  localStartMin?: number;
  /** Longest door-to-slopes time in minutes; null or absent = any. */
  maxDoorToSlopesMin?: number | null;
  /** Add `connectionExtraMin` where we guess a change of plane (estimates only; anchors are final). Default true. */
  assumeConnections?: boolean;
  connectionExtraMin?: number;
  /** Overrides of the other origins, kept apart so nothing leaks between them. The active origin's are in the two fields below. */
  byOrigin?: Record<string, OriginOverrides>;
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
  | 'too-far'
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
  flightSource: 'you' | 'assumption' | 'anchor' | 'estimate' | 'recorded' | 'local' | null;
  /** 'added': a change of plane is assumed and its minutes are in `flightMin`. 'included': hand-set number that already allows for one. 'off': likely, but you switched it off. */
  flightConnection: 'added' | 'included' | 'off' | null;
  /** Minutes added for the assumed change of plane (0 when none). */
  flightExtraMin: number;
  /** No flight leg: you start at this gateway already. */
  local: boolean;
  /** "Already there" plus a flight inside Japan: the airport it leaves from. */
  domesticFrom?: string;
  /** Chosen over a nearer airport because a nonstop is listed to it from your city: that nearer airport. */
  nearerUnlisted?: { airport: string; driveMin: number };
  /** From leaving the door to reaching the resort, minutes (earliest). Null when not worked out. */
  doorToSlopesMin: number | null;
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
  /** True when this origin has no route to the resort in the data at all (an "already there" origin far away). */
  notCovered?: boolean;
  notes: string[];
}
