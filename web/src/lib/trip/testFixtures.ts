/** Small hand-made logistics file and rules for the trip tests. The numbers mirror docs/design/07_trip_planner.md section 7. */
import { DEFAULT_BUFFERS } from './assumptions';
import type { TransfersFile, TripRules } from './types';

const gw = (from: string, drive_min: number, km: number, check: string | null = null, kind: 'airport' | 'rail_hub' = 'airport') => ({ from, kind, km, drive_min, check });

export const FIXTURE: TransfersFile = {
  attribution: ['test'],
  fix_the_map: 'https://www.openstreetmap.org/fixthemap',
  drive_min_is: 'free-flow, no traffic, no winter conditions',
  rail_times_note: 'no rail times',
  origins: ['LHR'],
  airports: {
    LHR: { name: 'London Heathrow Airport', lat: 51.4706, lon: -0.4619, timezone: 'Europe/London', country: 'GB' },
    GVA: { name: 'Geneva International Airport', lat: 46.2381, lon: 6.10895, timezone: 'Europe/Zurich', country: 'CH' },
    TRN: { name: 'Turin Airport', lat: 45.2008, lon: 7.6496, timezone: 'Europe/Rome', country: 'IT' },
    HND: { name: 'Tokyo Haneda International Airport', lat: 35.5497, lon: 139.787, timezone: 'Asia/Tokyo', country: 'JP' },
    SLC: { name: 'Salt Lake City International Airport', lat: 40.7884, lon: -111.9778, timezone: 'America/Denver', country: 'US' },
  },
  rail_hubs: { 'rail:nagano': { name: 'Nagano Station', timezone: 'Asia/Tokyo' } },
  resorts: {
    // The design's approximate Tarentaise point: 142 min free-flow, 137.6 km.
    'tarentaise-point': { gateways: [gw('GVA', 142, 137.6)], notes: ['Saturday changeover traffic can add hours.'] },
    chamonix: { gateways: [gw('GVA', 111, 102.1, 'last-mile track re-timed (router said 31 min more)')], notes: [] },
    'pass-only': { gateways: [gw('TRN', 151, 148.6, 'route uses a pass closed in winter: Col du Mont-Cenis')], notes: [] },
    mixed: { gateways: [gw('TRN', 120, 120, 'route uses a pass closed in winter: Col du Petit-Saint-Bernard'), gw('GVA', 190, 180)], notes: [] },
    far: { gateways: [gw('GVA', 300, 300)], notes: [] },
    hakuba: { gateways: [gw('rail:nagano', 55, 40, null, 'rail_hub'), gw('HND', 268, 250)], notes: [] },
    alta: { gateways: [gw('SLC', 52, 50)], notes: [] },
  },
};

/** The design's section 7 assumptions: leave the door 17:30, back by Monday 08:00, 115 min flight, 6 h sleep. */
export function docRules(over: Partial<TripRules> = {}): TripRules {
  return {
    originAirports: ['LHR'],
    originTz: 'Europe/London',
    originLabel: 'London',
    earliestDeparture: '2026-12-04T17:30',
    latestReturn: '2026-12-07T08:00',
    buffers: { ...DEFAULT_BUFFERS, sleepMin: 360 },
    maxDriveMin: 240,
    winterDriveFactor: 1.25,
    liftOpen: '09:00',
    liftClose: '16:30',
    assumedFlightMin: { GVA: 115 },
    railMin: {},
    includeWinterFlaggedRoutes: false,
    minSkiDays: 1,
    ...over,
  };
}
