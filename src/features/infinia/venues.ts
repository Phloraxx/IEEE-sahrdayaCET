// Event Venue Directory · Quick Guide. Marker numbers and floors are as printed.
export const venues = [
  {
    id: 1,
    name: "Main Block",
    x: 52.6,
    y: 64,
    floors: [
      ["Ground", "Jasmine Hall"],
      ["First", "AI Lab · Classrooms 1101, 1105, 1114"],
      [
        "Second",
        "Classrooms 1207, 1208, 1216, 1217 · Computer Center, Computer Lab 2 (1212)",
      ],
    ],
  },
  {
    id: 2,
    name: "Bio Block",
    x: 41,
    y: 50.4,
    floors: [
      ["Ground", "Agappe Lab · Classrooms 2002, 2003, 2004 · CPS Lab (2010)"],
      ["First", "Seminar Hall (2311)"],
      ["Second", "Classrooms 1216, 1217"],
    ],
  },
  {
    id: 3,
    name: "Auditorium",
    x: 67.1,
    y: 43,
    floors: [["Ground", "Multi Purpose Indoor Stadium"]],
  },
  {
    id: 4,
    name: "Knowledge Center",
    x: 41.7,
    y: 34,
    floors: [
      ["Ground", "Library"],
      ["Second", "Multimedia Hall"],
    ],
  },
  {
    id: 5,
    name: "Decennial Block",
    x: 71.7,
    y: 24.8,
    floors: [
      ["Ground", "AICTE Idea Lab · EEE Lab 4 (3005) · Quadrangle"],
      ["First", "Computer Lab 2 (3207)"],
      ["Second", "CS Lab 3 (3306)"],
    ],
  },
  {
    id: 10,
    name: "SIMS",
    x: 88.8,
    y: 84,
    floors: [["First", "Bishop James Pazhayattil Auditorium"]],
  },
] as const;
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/centre/g, "center")
    .replace(/[^a-z0-9]/g, "");
export function findVenues(term: string) {
  const q = normalize(term);
  if (/^\d{1,2}$/.test(q)) return venues.filter((v) => v.id === Number(q));
  return venues.filter(
    (v) =>
      v.id.toString() === q ||
      normalize(v.name).includes(q) ||
      v.floors.some((f) => normalize(f.join(" ")).includes(q)),
  );
}
export function venueUrl(place: string) {
  const matches = findVenues(place);
  const explicit = venues.filter((v) =>
    normalize(place).includes(normalize(v.name)),
  );
  const v =
    matches.length === 1
      ? matches[0]
      : explicit.length === 1
        ? explicit[0]
        : undefined;
  return `/infinia${v ? `#block-${v.id}` : "#campus"}`;
}
