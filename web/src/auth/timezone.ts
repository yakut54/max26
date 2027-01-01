export function timezoneLabel(zone: string) {
  if (zone === "Asia/Novosibirsk") return "Новосибирск (UTC+7)";
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(new Date());
    const offset = parts.find((part) => part.type === "timeZoneName")?.value ?? "GMT";
    return zone + " (" + offset.replace("GMT", "UTC") + ")";
  } catch {
    return zone;
  }
}

export function timezoneOptions() {
  return Intl.supportedValuesOf("timeZone").map((zone) => ({ value: zone, label: timezoneLabel(zone) }));
}
