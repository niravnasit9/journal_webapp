export interface IstSessionDef {
  id: string;
  label: string;
  startIstMins: number;
  endIstMins: number;
}

export const DOMESTIC_IST_SESSIONS: IstSessionDef[] = [
  { id: "MORNING", label: "Morning (09:15–11:30)", startIstMins: 555, endIstMins: 690 },
  { id: "MIDDAY", label: "Midday (11:30–14:00)", startIstMins: 690, endIstMins: 840 },
  { id: "CLOSING", label: "Closing (14:00–15:30)", startIstMins: 840, endIstMins: 931 },
];

export const GLOBAL_IST_SESSIONS: IstSessionDef[] = [
  { id: "ASIAN", label: "Asian (05:30–13:30)", startIstMins: 330, endIstMins: 810 },
  { id: "LONDON", label: "London (13:30–18:30)", startIstMins: 810, endIstMins: 1110 },
  { id: "NY_OVERLAP", label: "NY Overlap (18:30–22:30)", startIstMins: 1110, endIstMins: 1350 },
];

export function classifyIstSession(isoTimestamp: string, isDomestic: boolean): string {
  const dt = new Date(isoTimestamp);
  if (isNaN(dt.getTime())) return isDomestic ? "Off-Peak" : "Late NY (22:30–05:30)";

  const utcMins = dt.getUTCHours() * 60 + dt.getUTCMinutes();
  const istMins = (utcMins + 330) % 1440;

  const list = isDomestic ? DOMESTIC_IST_SESSIONS : GLOBAL_IST_SESSIONS;
  const hit = list.find((s) => istMins >= s.startIstMins && istMins < s.endIstMins);
  if (hit) return hit.label;

  return isDomestic ? "Off-Peak" : "Late NY (22:30–05:30)";
}
