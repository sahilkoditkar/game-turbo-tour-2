// Cars, upgrades, events, championships and balance numbers.

/*
 * Car numbers
 *   top    km/h            power  W/kg, sets how hard it pulls
 *   grip   lateral g       brake  g
 *   aero   extra grip at speed (1 = double grip at 90 m/s)
 *   drift  how far the tail will hang out, 1 = normal
 *   rally  0..1, how little it minds leaving the road
 *   awd    0..1, how much of its grip it can use to pull away
 */
export const CARS = [
  { id: 'retro62', name: 'Retro 62 Roadster', price: 0, cls: 'D', top: 188, power: 120, grip: 1.06, brake: 1.0, aero: 0, mass: 940, drift: 1.1, rally: 0, awd: 0.62,
    body: 'roadster', len: 3.95, wid: 1.62, wb: 2.35, wheel: 0.32, color: '#d8372a', blurb: 'Small, light and honest. The car everybody starts with.', voice: 0.95 },
  { id: 'pocket', name: 'Pocket GT', price: 4500, cls: 'D', top: 205, power: 145, grip: 1.14, brake: 1.06, aero: 0.02, mass: 1080, drift: 0.8, rally: 0.15, awd: 0.7,
    body: 'hatch', len: 3.85, wid: 1.74, wb: 2.5, wheel: 0.32, color: '#f2b632', blurb: 'A hot hatch that punches above its size on twisty roads.', voice: 1.1 },
  { id: 'fox', name: 'Rally Fox', price: 8500, cls: 'C', top: 210, power: 178, grip: 1.15, brake: 1.08, aero: 0.03, mass: 1160, drift: 1.2, rally: 0.8, awd: 0.92,
    body: 'rally', len: 4.15, wid: 1.8, wb: 2.52, wheel: 0.35, color: '#f4f1e8', accent: '#1f6fd1', blurb: 'Knobbly tyres and mud flaps. Dirt is where it belongs.', voice: 1.05 },
  { id: 'bruiser', name: 'Bruiser 70', price: 12000, cls: 'C', top: 238, power: 222, grip: 1.07, brake: 1.0, aero: 0, mass: 1620, drift: 1.35, rally: 0, awd: 0.6,
    body: 'muscle', len: 4.85, wid: 1.95, wb: 2.8, wheel: 0.36, color: '#243b2e', accent: '#f4f1e8', blurb: 'Big engine, soft springs, happiest going sideways.', voice: 0.7 },
  { id: 'vento', name: 'Vento Coupe', price: 15500, cls: 'B', top: 250, power: 228, grip: 1.26, brake: 1.15, aero: 0.05, mass: 1380, drift: 1, rally: 0, awd: 0.7,
    body: 'coupe', len: 4.4, wid: 1.85, wb: 2.6, wheel: 0.34, color: '#2f7f86', blurb: 'A balanced sports coupe with no bad habits.', voice: 1.0 },
  { id: 'kanji', name: 'Kanji R', price: 20000, cls: 'B', top: 258, power: 262, grip: 1.33, brake: 1.2, aero: 0.12, mass: 1420, drift: 1.25, rally: 0.1, awd: 0.88,
    body: 'tuner', len: 4.5, wid: 1.88, wb: 2.65, wheel: 0.35, color: '#3a56c5', blurb: 'All-wheel drive, twin turbos and a wing you could eat off.', voice: 1.15 },
  { id: 'gravel', name: 'Gravel King', price: 24500, cls: 'A', top: 248, power: 290, grip: 1.3, brake: 1.22, aero: 0.1, mass: 1230, drift: 1.25, rally: 1, awd: 0.97,
    body: 'rally', len: 4.2, wid: 1.9, wb: 2.55, wheel: 0.36, color: '#1c2b4a', accent: '#ffc83d', blurb: 'A full rally car. Barely notices when the road ends.', voice: 1.2 },
  { id: 'strada', name: 'Strada GT', price: 29000, cls: 'A', top: 288, power: 325, grip: 1.42, brake: 1.3, aero: 0.12, mass: 1510, drift: 1.05, rally: 0, awd: 0.75,
    body: 'gt', len: 4.65, wid: 1.96, wb: 2.7, wheel: 0.36, color: '#8c1c2b', blurb: 'A front-engined grand tourer built for long, fast roads.', voice: 0.85 },
  { id: 'falco', name: 'Falco V10', price: 36000, cls: 'S', top: 318, power: 405, grip: 1.53, brake: 1.42, aero: 0.25, mass: 1430, drift: 1, rally: 0, awd: 0.85,
    body: 'super', len: 4.5, wid: 2.0, wb: 2.65, wheel: 0.36, color: '#ff7a1a', blurb: 'A mid-engined wedge with a voice like a chainsaw choir.', voice: 1.3 },
  { id: 'endura', name: 'Endura LMP', price: 45000, cls: 'S', top: 322, power: 450, grip: 1.62, brake: 1.6, aero: 0.6, mass: 930, drift: 0.8, rally: 0, awd: 0.86,
    body: 'proto', len: 4.7, wid: 2.0, wb: 2.9, wheel: 0.36, color: '#f4f1e8', accent: '#d8372a', blurb: 'An endurance prototype. The faster it goes, the harder it sticks.', voice: 1.1 },
  { id: 'zenith', name: 'Zenith Hyper', price: 52000, cls: 'X', top: 372, power: 560, grip: 1.62, brake: 1.6, aero: 0.45, mass: 1390, drift: 0.95, rally: 0, awd: 0.96,
    body: 'hyper', len: 4.6, wid: 2.04, wb: 2.7, wheel: 0.37, color: '#23262f', accent: '#19c2b0', blurb: 'The fastest thing on the island in a straight line.', voice: 0.9 },
  { id: 'apex', name: 'Apex F1', price: 60000, cls: 'X', top: 348, power: 680, grip: 1.82, brake: 2.0, aero: 1.3, mass: 790, drift: 0.7, rally: 0, awd: 0.84,
    body: 'f1', len: 5.3, wid: 1.95, wb: 3.4, wheel: 0.36, color: '#e0262d', accent: '#f4f1e8', blurb: 'Open wheels, enormous wings. Nothing else corners like it.', voice: 1.6 },
];
export const CAR = Object.fromEntries(CARS.map((c) => [c.id, c]));

export const PAINTS = ['#d8372a', '#ff7a1a', '#ffc83d', '#7fb03a', '#243b2e', '#19c2b0', '#2f7f86', '#3a56c5', '#1c2b4a', '#6d4a9c', '#d96a9a', '#8c1c2b', '#f4f1e8', '#9aa3a8', '#4a4f57', '#17191f'];

export const UPGRADES = {
  engine: { name: 'Engine', blurb: 'More power and a higher top speed' },
  tires: { name: 'Tires', blurb: 'More cornering grip' },
  brakes: { name: 'Brakes', blurb: 'Shorter stopping distances' },
  aero: { name: 'Aero', blurb: 'Extra grip at high speed' },
};
export const MAX_UPGRADE = 5;
export const upgradeCost = (carId, level) =>
  Math.round(((450 + CAR[carId].price * 0.035) * Math.pow(1.55, level)) / 50) * 50;

export const noUpgrades = () => ({ engine: 0, tires: 0, brakes: 0, aero: 0 });

/** Physics numbers for a car with its upgrades applied. */
export function carSpec(id, upg = noUpgrades()) {
  const c = CAR[id];
  return {
    id, car: c,
    vTop: (c.top / 3.6) * (1 + 0.014 * upg.engine),
    power: c.power * (1 + 0.065 * upg.engine),
    grip: c.grip * (1 + 0.032 * upg.tires),
    brake: c.brake * (1 + 0.06 * upg.brakes) * (1 + 0.012 * upg.tires),
    aero: c.aero + 0.05 * upg.aero,
    mass: c.mass, drift: c.drift, rally: c.rally, awd: c.awd,
    wb: c.wb, len: c.len, wid: c.wid,
  };
}

/** One number for how quick a car is; used to pick fair opponents. */
export function rating(id, upg) {
  const s = carSpec(id, upg);
  return Math.round(s.vTop * 3.0 + s.power * 0.38 + s.grip * 150 + s.brake * 40 + s.aero * 70);
}

export const REGIONS = {
  city: { name: 'Punawadi', color: '#8d97a8' },
  meadow: { name: 'Green Vale', color: '#8fbf5a' },
  forest: { name: 'Pinewood', color: '#3f7a48' },
  desert: { name: 'Red Mesa', color: '#dd9a55' },
  alpine: { name: 'White Horn', color: '#dfe8ee' },
  coast: { name: 'The Shore', color: '#f0dba4' },
};

export const DIFFICULTY = {
  easy: { name: 'Easy', skill: 0.77 },
  medium: { name: 'Medium', skill: 0.86 },
  hard: { name: 'Hard', skill: 0.935 },
  legend: { name: 'Legend', skill: 1.0 },
  dynamic: { name: 'Dynamic', skill: 0.95, dynamic: true },
};

export const START_CREDITS = 5000;
export const STAR_CREDITS = 250;
export const LEVEL_CREDITS = 2000;
export const XP = { win: 1000, podium: 650, finish: 300, star: 200, board: 60, discover: 40, nearMiss: 8, champ: 1200 };

/** Prize for finishing in position `pos` (1-based) out of an event's purse. */
export const prizeFor = (purse, pos) => Math.round((purse * ([1, 0.65, 0.45, 0.3, 0.22, 0.16][pos - 1] ?? 0.1)) / 10) * 10;

/** The 20 race events of the open world. `pos` is where on the island to put the marker (snapped to a road). */
export const EVENTS = [
  { id: 'meadow', track: 'meadow', laps: 2, field: 6, purse: 1500, near: [-330, 300] },
  { id: 'harbour', track: 'harbour', laps: 3, field: 6, purse: 1700, near: [-1500, -190] },
  { id: 'palmbay', track: 'palmbay', laps: 2, field: 7, purse: 1900, near: [-500, 1650] },
  { id: 'pinewood', track: 'pinewood', laps: 2, field: 7, purse: 2100, near: [-2100, 430] },
  { id: 'laguna', track: 'laguna', laps: 2, field: 7, purse: 2400, near: [1050, 1560] },
  { id: 'styria', track: 'styria', laps: 2, field: 8, purse: 2600, near: [-1010, -1180] },
  { id: 'redmesa', track: 'redmesa', laps: 2, field: 8, purse: 2800, near: [1450, 1180] },
  { id: 'monte', track: 'monte', laps: 2, field: 8, purse: 3000, near: [560, 560] },
  { id: 'saopaulo', track: 'saopaulo', laps: 2, field: 8, purse: 3200, near: [-600, 1150] },
  { id: 'glacier', track: 'glacier', laps: 2, field: 8, purse: 3400, near: [-1000, -2120] },
  { id: 'canyon', track: 'canyon', laps: 2, field: 8, purse: 3600, near: [2300, 1720] },
  { id: 'neon', track: 'neon', laps: 3, field: 8, purse: 3800, near: [-1230, 480] },
  { id: 'monza', track: 'monza', laps: 2, field: 10, purse: 4200, near: [-120, -380] },
  { id: 'airfield', track: 'airfield', laps: 2, field: 10, purse: 4500, near: [-520, -330] },
  { id: 'sakhir', track: 'sakhir', laps: 2, field: 10, purse: 4800, near: [1500, 2000] },
  { id: 'ardennes', track: 'ardennes', laps: 2, field: 10, purse: 5200, near: [-2430, 650] },
  { id: 'st-coast', track: 'st-coast', laps: 1, field: 8, purse: 2600, near: [300, -820] },
  { id: 'st-timber', track: 'st-timber', laps: 1, field: 8, purse: 3200, near: [-1960, -760] },
  { id: 'st-summit', track: 'st-summit', laps: 1, field: 8, purse: 3900, near: [-1420, -1690] },
  { id: 'st-desert', track: 'st-desert', laps: 1, field: 8, purse: 4600, near: [800, 1650] },
];
export const EVENT = Object.fromEntries(EVENTS.map((e) => [e.id, e]));

export const CHAMP_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const CHAMPS = [
  { id: 'rookie', name: 'Rookie Cup', level: 1, need: null, bonus: 6000, field: 6, skill: 0.82, near: [-620, 570],
    races: [['meadow', 2], ['harbour', 2], ['palmbay', 2]], blurb: 'Three short races for everyday cars.' },
  { id: 'pro', name: 'Pro Series', level: 5, need: 'rookie', bonus: 12000, field: 8, skill: 0.88, near: [330, 620],
    races: [['pinewood', 2], ['laguna', 2], ['redmesa', 2], ['styria', 2]], blurb: 'Four proper circuits and a fuller grid.' },
  { id: 'gp', name: 'Grand Prix', level: 8, need: 'pro', bonus: 22000, field: 10, skill: 0.94, near: [-1350, 1200],
    races: [['airfield', 2], ['monte', 2], ['monza', 2], ['saopaulo', 2], ['ardennes', 2]], blurb: 'Five classic layouts against ten quick drivers.' },
  { id: 'legends', name: 'Legends Endurance', level: 12, need: 'gp', bonus: 40000, field: 12, skill: 0.985, near: [-800, -1620],
    races: [['sakhir', 4], ['glacier', 4], ['ardennes', 4], ['st-desert', 1]], blurb: 'Long races, a full grid and no weak opponents.' },
];
export const CHAMP_NEED_PLACE = 3;

export const DRIVERS = ['M. Okafor', 'L. Brandt', 'S. Ferro', 'J. Tanaka', 'A. Lindqvist', 'R. Castellan', 'K. Novak', 'T. Mbeki', 'E. Duarte', 'P. Halloran', 'I. Sorokina', 'D. Achterberg', 'N. Rao', 'C. Beaumont'];

/** Star targets by kind of road. Speeds in km/h. */
export const TRAP_TARGETS = { highway: [170, 215, 265], coast: [150, 190, 235], lane: [120, 155, 190], street: [110, 140, 175], dirt: [95, 125, 155] };
export const ZONE_TARGETS = { highway: [140, 180, 225], coast: [120, 155, 195], lane: [95, 125, 155] };
export const DRIFT_TARGETS = [1500, 4000, 8000];
