# Turbo Tour

A 3D arcade racing game that runs entirely in the browser. Plain JavaScript modules and a vendored copy of Three.js: no build step, no server code. Every model, texture and sound is generated in code, and progress is kept in `localStorage`.

**Play it:** https://sahilkoditkar.github.io/game-turbo-tour-2/

## Ways to play

- **Play**: an open-world career on an island 6 km across, shaped like Pune district. 20 race events, 4 championships, 21 speed, drift and average-speed challenges, 40 boards to smash, tarmac, dirt, snow, sand and cobbled roads, garages, 12 cars and upgrades.
- **Quick Race**: any of the 20 tracks, with the laps, field and difficulty you choose.
- **Split Screen**: two players on one keyboard (WASD and arrows) or with gamepads.
- **Time Trial**: race the ghost of your own best lap.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Drive | WASD or arrows | Left stick, RT, LT |
| Handbrake | Space | A |
| Enter an event or garage | Enter | X |
| Camera, look back | C, B | Y, LB |
| Map | M | Back |
| Reset the car | R | |
| Pause | Esc | Start |

On a phone, hold it sideways and pick one of four layouts in Settings: slide to steer, steering wheel, tilt, or two-thumb buttons.

## Running it yourself

Browsers do not load JavaScript modules from `file://`, so serve the folder with any static file server:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Run the tests with `npm test` (Node 20 or newer, nothing to install).

## The map

The island is Pune district at 1:32. Its coast is the district's border, the rivers and dam lakes are the real ones (made wider, so you can see them), the highways follow the real main roads, and the city fills the real municipal outline, with the Mula and Mutha meeting in the middle. Side streets, buildings and hills are made up.

`src/pune.js` holds that data. `tools/make-map.py` made it, and you only need it to rebuild the map from the sources.

- District outline: [DataMeet India community](https://github.com/datameet/maps/tree/master/Districts), [CC BY 2.5 IN](https://creativecommons.org/licenses/by/2.5/in/). Simplified and rescaled.
- City outline: [Pune electoral wards 2022](https://github.com/datameet/Municipal_Spatial_Data/tree/master/Pune), digitised by SeerMaps for Nikhil VJ, published by DataMeet, MIT. Merged and simplified.
- Rivers and lakes: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), by way of [Overture Maps](https://overturemaps.org). `src/pune.js` is available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).

## Where things are

| Files in `src/` | What they do |
|---|---|
| `main.js`, `ui.js`, `hud.js`, `map.js` | App shell, menus, driving display, map screen |
| `car.js`, `crash.js`, `ai.js`, `traffic.js` | Driving model, collisions, opponents, traffic |
| `worlddef.js`, `pune.js`, `world.js`, `openworld.js` | The island: layout, map data, scene, career play |
| `trackdefs.js`, `trackscene.js`, `race.js`, `racesim.js` | Race tracks and races |
| `data.js`, `save.js` | Cars, prices, events, progression |
| `input.js`, `touch.js`, `audio.js`, `carmodel.js`, `fx.js` | Controls, sound, car models, effects |
