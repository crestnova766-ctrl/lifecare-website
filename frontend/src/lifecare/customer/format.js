// Date and time helpers for the patient portal (British format, local time).
export const fmtDay = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
export const fmtShortDay = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const fmtTime = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export function toYMD(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
export const STATUS_LABEL = {
  booked: "Booked", checked_in: "Checked in", attended: "Attended", no_show: "Missed",
  cancelled: "Cancelled", late_cancelled: "Cancelled (late)", rescheduled: "Moved",
};
