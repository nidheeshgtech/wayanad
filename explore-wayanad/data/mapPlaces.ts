/**
 * The map screen's places (components/drive/MapScreen): where each one starts the drive and what the panel says about
 * it. `at` is the same start the ?at= link takes (components/drive/DriveHud start()): "" = Adivaram, the bottom of the
 * churam. Distances come from the baked roads (public/terrain/churam-road.json, forest-road.json). `pin` is the marker's
 * spot on the map (data/mapRoute's 1200x1080 box) and which side its label sits.
 * Verify the copy against the game when places change.
 */
export type MapPlace = {
  id: "churam" | "lakkidi" | "kalpetta" | "bathery" | "christmas" | "muthanga";
  name: string; short: string; kind: string;
  line: string; what: string; far: string;
  at: string;
  pin: { x: number; y: number; label: "below" | "right" | "left" };
  /** Christmas Night (lib/christmas): shown in the season only; the drive starts as `at` with the town dressed */
  xmas?: true;
  /** whose stretch of road lights up (data/mapRoute STRETCH), if not its own */
  stretch?: "churam" | "lakkidi" | "kalpetta" | "bathery" | "muthanga";
};

export const MAP_PLACES: MapPlace[] = [
  { id: "churam", name: "Thamarassery Churam", short: "Churam", kind: "The climb", at: "",
    line: "Nine hairpins up the ghat.",
    what: "Buses and lorries on the bends, mist near the top. Your climb time goes on the leaderboard.",
    far: "12.6 km, Adivaram to the Lakkidi gate.",
    pin: { x: 470, y: 860, label: "right" } },
  { id: "lakkidi", name: "Lakkidi & Vythiri", short: "Lakkidi", kind: "The gate", at: "gate",
    line: "Through the gate, tea on both sides.",
    what: "Tea estates and errands to run on the way to Vythiri.",
    far: "Starts at the Lakkidi gate, 12.6 km up from Adivaram.",
    pin: { x: 432, y: 520, label: "left" } },
  { id: "kalpetta", name: "Kalpetta", short: "Kalpetta", kind: "Town", at: "kalpetta",
    line: "The main road and the bazaar street through town.",
    what: "Shops, buses and town traffic, and errands to run.",
    far: "27 km from Adivaram.",
    pin: { x: 600, y: 404, label: "below" } },
  { id: "bathery", name: "Sulthan Bathery", short: "Bathery", kind: "Town", at: "bathery",
    line: "The last town before the forest.",
    what: "From here NH766 runs into the Muthanga forest.",
    far: "20.3 km of forest road from here to the border.",
    pin: { x: 880, y: 392, label: "below" } },
  { id: "christmas", name: "Christmas in Bathery", short: "Christmas", kind: "Christmas Night", at: "bathery", xmas: true, stretch: "bathery",
    line: "Sulthan Bathery at night, dressed for Christmas.",
    what: "Star lanterns and gold lights over the road, the Christmas market, the town's tree and Christmas Papa.",
    far: "Carols on the radio. Here until 6 January.",
    pin: { x: 850, y: 282, label: "left" } },
  { id: "muthanga", name: "Muthanga", short: "Muthanga", kind: "Forest", at: "muthanga",
    line: "Through the sanctuary to the Karnataka border.",
    what: "Forest checkposts on the way, and the border gate at the end.",
    far: "About 8 km to the border gate.",
    pin: { x: 1000, y: 470, label: "below" } },
];
