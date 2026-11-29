// Погода под часами. Город берём из настроек табло, результат храним полчаса.
window.TabloWeather = (() => {
  const { React } = window.TabloUI;
  const refreshInterval = 30 * 60 * 1000;
  const cacheKey = "tablo.weather.v1";

  function readCache(city) {
    try {
      const entry = JSON.parse(localStorage.getItem(cacheKey));
      if (entry?.city === city && Number.isFinite(entry.temperature))
        return entry;
    } catch {
      // Виджет работает и при недоступном локальном хранилище.
    }
  }

  async function getJson(url, signal) {
    const response = await fetch(url, { signal, credentials: "omit" });
    if (!response.ok) throw new Error("Погода недоступна");
    return response.json();
  }

  async function resolveCity(city, signal) {
    if (city.toLowerCase() === "москва") {
      return { name: "Москва", latitude: 55.75, longitude: 37.62 };
    }
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.search = new URLSearchParams({ name: city, language: "ru", count: 1 });
    const { results } = await getJson(url, signal);
    if (!results?.length) throw new Error("Город не найден");
    return results[0];
  }

  function condition(code, day) {
    if (code === 0) return day ? ["☀️", "Ясно"] : ["🌙", "Ясно"];
    if (code === 1 || code === 2)
      return [day ? "🌤️" : "☁️", "Переменная облачность"];
    if (code === 3) return ["☁️", "Пасмурно"];
    if (code === 45 || code === 48) return ["🌫️", "Туман"];
    if ([71, 73, 75, 77, 85, 86].includes(code)) return ["🌨️", "Снег"];
    if (code >= 95) return ["⛈️", "Гроза"];
    if (code >= 51 && code <= 82) return ["🌧️", "Осадки"];
    return ["🌡️", "Температура воздуха"];
  }

  return function Weather({ city }) {
    const [report, setReport] = React.useState(() => readCache(city));
    const [message, setMessage] = React.useState("Загружаем погоду…");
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
            latitude: place.latitude,
            longitude: place.longitude,
            current: "temperature_2m,weather_code,is_day",
          });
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
            error.message === "Город не найден"
              ? "Город не найден"
              : "Погода недоступна",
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
        { className: "weather", title: city },
        message,
      );
    const [icon, label] = condition(report.code, report.day);
    const degrees =
      new Intl.NumberFormat("ru-RU", { signDisplay: "exceptZero" }).format(
        report.temperature,
      ) + " °C";
    const description = [report.place.name, label, degrees, "Open-Meteo"].join(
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
      degrees,
    );
  };
})();
