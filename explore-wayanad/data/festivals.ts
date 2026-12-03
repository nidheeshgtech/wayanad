/**
 * Festivals by date (lib/festival picks today's, on the clock in India): the towns along the drive dress for them
 * (components/scene/Festive), the start screen and the radio mention them, and New Year's midnight has fireworks.
 * `from` / `to` are dates in India, inclusive. Dates that move with the calendar are marked verify: check each year
 * against the Kerala government's holiday list.
 *
 * decor  stars   paper star lanterns (nakshatram) hung along the towns, Kerala's Christmas
 *        lights  strings of small lamps over the road (Diwali, Vishu, Onam)
 */
export type Festival = {
  id: string; name: string; from: string; to: string; decor: "stars" | "lights";
  /** the lights' colours (hex) */
  colours: number[];
  /** the start screen's line */
  line: string;
  /** the radio's line, in Manglish */
  rj: string;
  verify?: boolean;
};

export const FESTIVALS: Festival[] = [
  { id: "christmas", name: "Christmas", from: "2026-12-01", to: "2026-12-30", decor: "stars", colours: [0xf2c14e, 0xe0533d, 0xf4f1e6, 0x6fa8dc],
    line: "Christmas in Wayanad: star lanterns are up in Vythiri and Kalpetta", rj: "Christmas season aanu, Kalpetta-yil nakshathrangal thookki" },
  { id: "newyear", name: "New Year", from: "2026-12-31", to: "2027-01-01", decor: "stars", colours: [0xf2c14e, 0xe0533d, 0xf4f1e6, 0x6fa8dc],
    line: "New Year in Wayanad: fireworks at midnight, India time", rj: "Puthuvalsara raathri, midnight-il pataakkam undu" },
  { id: "vishu", name: "Vishu", from: "2027-04-13", to: "2027-04-15", decor: "lights", colours: [0xf5c518, 0xf7d046, 0xffe9a3], verify: true,
    line: "Vishu in Wayanad: konna gold along the road", rj: "Vishu aashamsakal, kanikonna pootha samayam" },
  { id: "onam", name: "Onam", from: "2027-09-04", to: "2027-09-13", decor: "lights", colours: [0xf5a623, 0xf7d046, 0xe0533d, 0xfff1c9], verify: true,
    line: "Onam in Wayanad: Thiruvonam is 12 September", rj: "Onam vannu, pookkalam ittu, sadya kazhichu varoo" },
  { id: "diwali", name: "Diwali", from: "2027-10-28", to: "2027-10-30", decor: "lights", colours: [0xffb347, 0xffd27f, 0xff8c42], verify: true,
    line: "Deepavali in Wayanad: lamps along the towns", rj: "Deepavali aashamsakal, vilakkukal kathichu" },
  { id: "christmas-27", name: "Christmas", from: "2027-12-01", to: "2027-12-30", decor: "stars", colours: [0xf2c14e, 0xe0533d, 0xf4f1e6, 0x6fa8dc],
    line: "Christmas in Wayanad: star lanterns are up in Vythiri and Kalpetta", rj: "Christmas season aanu, Kalpetta-yil nakshathrangal thookki" },
  { id: "newyear-28", name: "New Year", from: "2027-12-31", to: "2028-01-01", decor: "stars", colours: [0xf2c14e, 0xe0533d, 0xf4f1e6, 0x6fa8dc],
    line: "New Year in Wayanad: fireworks at midnight, India time", rj: "Puthuvalsara raathri, midnight-il pataakkam undu" },
];
