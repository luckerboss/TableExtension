// Погода под часами. Город берём из настроек табло, результат храним полчаса.
import * as React from "react";
import { useI18n, type TranslationKey } from "../i18n";
type Place = { name: string; latitude: number; longitude: number };
type Report = { city: string; place: Place; updated: number; temperature: number; code: number; day: number };

const refreshInterval = 30 * 60 * 1000;
const cacheKey = "tablo.weather.v1";

function readCache(city: string): Report | undefined {
  try {
    const entry = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (entry?.city === city && Number.isFinite(entry.temperature))
      return entry;
  } catch {
    // Виджет работает и при недоступном локальном хранилище.
  }
}

async function getJson(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok) throw new Error("WEATHER_UNAVAILABLE");
  return response.json();
}

async function resolveCity(city: string, signal: AbortSignal) {
  if (city.toLowerCase() === "москва") {
    return { name: "Москва", latitude: 55.75, longitude: 37.62 };
  }
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: city, language: "ru", count: "1" }).toString();
  const { results } = await getJson(url, signal);
  if (!results?.length) throw new Error("CITY_NOT_FOUND");
  return results[0];
}

function condition(code: number, day: number): [string, TranslationKey] {
  if (code === 0) return day ? ["☀️", "clear"] : ["🌙", "clear"];
  if (code === 1 || code === 2)
    return [day ? "🌤️" : "☁️", "partlyCloudy"];
  if (code === 3) return ["☁️", "overcast"];
  if (code === 45 || code === 48) return ["🌫️", "fog"];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ["🌨️", "snow"];
  if (code >= 95) return ["⛈️", "thunderstorm"];
  if (code >= 51 && code <= 82) return ["🌧️", "precipitation"];
  return ["🌡️", "airTemperature"];
}

export function Weather({ city }: { city: string }) {
  const { t, locale } = useI18n();
  const [report, setReport] = React.useState<Report | null | undefined>(() => readCache(city));
  const [message, setMessage] = React.useState<TranslationKey>("weatherLoading");
  React.useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      const cached = readCache(city);
      if (cached && Date.now() - cached.updated < refreshInterval) {
        setReport(cached);
        return;
      }
      try {
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10000),
        ]);
        const place = cached?.place || (await resolveCity(city, signal));
        const url = new URL("https://api.open-meteo.com/v1/forecast");
        url.search = new URLSearchParams({
          latitude: String(place.latitude),
          longitude: String(place.longitude),
          current: "temperature_2m,weather_code,is_day",
        }).toString();
        const { current } = await getJson(url, signal);
        if (!Number.isFinite(current?.temperature_2m)) throw new Error();
        const entry = {
          city,
          place,
          updated: Date.now(),
          temperature: Math.round(current.temperature_2m),
          code: current.weather_code,
          day: current.is_day,
        };
        if (controller.signal.aborted) return;
        setReport(entry);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(entry));
        } catch {}
      } catch (error) {
        if (controller.signal.aborted) return;
        setReport(null);
        setMessage(
          error instanceof Error && error.message === "CITY_NOT_FOUND"
            ? "cityNotFound"
            : "weatherUnavailable",
        );
      }
    }
    refresh();
    const timer = setInterval(refresh, refreshInterval);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [city]);

  if (!report)
    return React.createElement(
      "small",
      { className: "weather", title: [city, t[message]].join(" · ") },
      React.createElement("span", { className: "weather-label" }, t[message]),
    );
  const [icon, label] = condition(report.code, report.day);
  const degrees =
    new Intl.NumberFormat(locale, { signDisplay: "exceptZero" }).format(
      report.temperature,
    ) + " °C";
  const description = [report.place.name, t[label], degrees, "Open-Meteo"].join(
    " · ",
  );
  return React.createElement(
    "a",
    {
      className: "weather",
      href: "https://open-meteo.com/",
      target: "_blank",
      rel: "noopener noreferrer",
      title: description,
      "aria-label": description,
    },
    React.createElement("span", { "aria-hidden": true }, icon),
    React.createElement("span", { className: "weather-label" }, degrees),
  );
}
