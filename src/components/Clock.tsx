import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { Weather } from "./Weather";

export function Clock({ city }: { city?: string }) {
  const { locale } = useI18n();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);
  const date = now.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return (
    <div className="clockface">
      <time>
        {now.toLocaleTimeString(locale, {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </time>
      <span title={date}>
        {date}
      </span>
      {city && <Weather city={city} key={city} />}
    </div>
  );
}
