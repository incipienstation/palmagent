import { usePinkyLanguage } from "../pinky-language";

const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
const formats = { en: new Intl.DateTimeFormat("en", options), ko: new Intl.DateTimeFormat("ko", options) };

export function pinkyTimeBreak(time: number | undefined, previous: number | undefined) {
  return time !== undefined && (previous === undefined || time - previous >= 30 * 60_000 || new Date(time).toDateString() !== new Date(previous).toDateString());
}

export function PinkyTime({ time }: { time: number }) {
  const format = formats[usePinkyLanguage()];
  return <time className="my-3 block text-center font-sans text-xs text-muted-foreground" dateTime={new Date(time).toISOString()}>{format.format(time)}</time>;
}
