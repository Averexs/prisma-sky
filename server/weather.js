'use strict';
// Weather via Open-Meteo (free, no API key). Cached for 20 minutes.
const store = require('./store');

const CODES = {
  0: ['Clear', '☀️', '🌙'], 1: ['Mostly clear', '🌤️', '🌙'], 2: ['Partly cloudy', '⛅', '☁️'], 3: ['Cloudy', '☁️', '☁️'],
  45: ['Fog', '🌫️'], 48: ['Fog', '🌫️'],
  51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'],
  56: ['Freezing drizzle', '🌧️'], 57: ['Freezing drizzle', '🌧️'],
  61: ['Light rain', '🌦️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'],
  66: ['Freezing rain', '🌧️'], 67: ['Freezing rain', '🌧️'],
  71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'], 77: ['Snow grains', '🌨️'],
  80: ['Showers', '🌦️'], 81: ['Showers', '🌧️'], 82: ['Violent showers', '⛈️'],
  85: ['Snow showers', '🌨️'], 86: ['Snow showers', '❄️'],
  95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm & hail', '⛈️'], 99: ['Thunderstorm & hail', '⛈️']
};
function describe(code, isDay) {
  const c = CODES[code] || ['—', '🌡️'];
  return { label: c[0], icon: (isDay === 0 && c[2]) ? c[2] : c[1] };
}

let cache = { key: '', at: 0, data: null, error: null };

async function getWeather() {
  const loc = store.get().settings.location || {};
  if (loc.lat === undefined || loc.lat === '' || loc.lon === undefined || loc.lon === '') {
    return { error: 'Set a location in the admin console' };
  }
  const units = loc.units === 'celsius' ? 'celsius' : 'fahrenheit';
  const key = [loc.lat, loc.lon, units].join(',');
  if (cache.key === key && cache.data && Date.now() - cache.at < 20 * 60 * 1000) return cache.data;
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(loc.lat) +
    '&longitude=' + encodeURIComponent(loc.lon) +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
    '&hourly=temperature_2m,weather_code,precipitation_probability,is_day' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
    '&timezone=auto&forecast_days=7' +
    '&temperature_unit=' + units + '&wind_speed_unit=' + (units === 'celsius' ? 'kmh' : 'mph');
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    const cur = j.current || {};
    const data = {
      location: loc.name || '',
      units: units === 'celsius' ? '°C' : '°F',
      windUnits: units === 'celsius' ? 'km/h' : 'mph',
      current: Object.assign({
        temp: Math.round(cur.temperature_2m), feels: Math.round(cur.apparent_temperature),
        humidity: cur.relative_humidity_2m, wind: Math.round(cur.wind_speed_10m), code: cur.weather_code
      }, describe(cur.weather_code, cur.is_day)),
      daily: (j.daily && j.daily.time || []).map((d, i) => Object.assign({
        date: d,
        max: Math.round(j.daily.temperature_2m_max[i]),
        min: Math.round(j.daily.temperature_2m_min[i]),
        precip: j.daily.precipitation_probability_max ? j.daily.precipitation_probability_max[i] : null,
        sunrise: j.daily.sunrise ? j.daily.sunrise[i] : null,
        sunset: j.daily.sunset ? j.daily.sunset[i] : null,
        code: j.daily.weather_code[i]
      }, describe(j.daily.weather_code[i], 1))),
      hourly: [],
      updatedAt: Date.now()
    };
    if (j.hourly && j.hourly.time) {
      const nowKey = (cur.time || '').slice(0, 13);
      let startIdx = j.hourly.time.findIndex(t => t.slice(0, 13) === nowKey);
      if (startIdx < 0) startIdx = 0;
      for (let i = startIdx; i < Math.min(startIdx + 12, j.hourly.time.length); i++) {
        data.hourly.push(Object.assign({
          time: j.hourly.time[i],
          temp: Math.round(j.hourly.temperature_2m[i]),
          precip: j.hourly.precipitation_probability ? j.hourly.precipitation_probability[i] : null
        }, describe(j.hourly.weather_code[i], j.hourly.is_day ? j.hourly.is_day[i] : 1)));
      }
    }
    cache = { key, at: Date.now(), data, error: null };
    return data;
  } catch (e) {
    console.warn('[weather] ' + e.message);
    if (cache.data && cache.key === key) return Object.assign({}, cache.data, { stale: true });
    return { error: 'Weather unavailable: ' + e.message };
  }
}

async function geocode(q) {
  const url = 'https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json&name=' + encodeURIComponent(q);
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  return (j.results || []).map(r => ({
    name: [r.name, r.admin1, r.country_code].filter(Boolean).join(', '),
    lat: r.latitude, lon: r.longitude
  }));
}

function invalidate() { cache.at = 0; }

module.exports = { getWeather, geocode, invalidate };
