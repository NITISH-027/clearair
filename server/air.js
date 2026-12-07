/**
 * Air quality loading: place lookup, live Open-Meteo readings, manual AQI
 * readings and the response cache that sits in front of them.
 */
import { aqiToPm25 } from '../shared/aqi.js';
import { looksLikeInjection, sanitizeLabel } from '../shared/sanitize.js';
import {
  AIR_FORECAST_DAYS,
  AIR_HOURLY_POINTS,
  AIR_SOURCE,
  AIR_URL,
  COORDS_PLACE_NAME,
  GEOCODE_URL,
  MANUAL_SOURCE,
  PLACE_FALLBACK_NAME,
} from './config.js';
import { NotFoundError, UpstreamApiError } from './errors.js';
import { fetchJsonWithRetry } from './upstream.js';

/**
 * @typedef {object} AirDeps
 * @property {typeof fetch} fetchImpl
 * @property {import('./cache.js').TtlCache<import('../shared/types.js').AirData>} airCache
 * @property {import('./retry.js').RetryOptions} retry
 */
/** @typedef {import('../shared/types.js').Place} Place */

const COORDS_CACHE_DECIMALS = 2;

/**
 * @param {{time: unknown, pm25: unknown, usAqi: unknown}} raw
 * @param {string} currentTime
 * @returns {{time: string, pm25: number, aqi: number}|null}
 */
function hourlyPoint({ time, pm25, usAqi }, currentTime) {
  if (typeof time !== 'string' || time < currentTime) {
    return null;
  }
  if (typeof pm25 !== 'number' || !Number.isFinite(pm25) || typeof usAqi !== 'number' || !Number.isFinite(usAqi)) {
    return null;
  }
  return { time, pm25, aqi: usAqi };
}

/**
 * Reduce an Open-Meteo hourly block to the next 24 valid points from `currentTime`.
 * @param {{time?: string[], pm2_5?: number[], us_aqi?: number[]}|undefined} hourly
 * @param {string} currentTime
 * @returns {Array<{time: string, pm25: number, aqi: number}>}
 */
export function pickHourly(hourly, currentTime) {
  const { time: times, pm2_5: pm, us_aqi: aqi } = hourly ?? {};
  if (!Array.isArray(times) || !Array.isArray(pm) || !Array.isArray(aqi)) {
    return [];
  }
  /** @type {Array<{time: string, pm25: number, aqi: number}>} */
  const points = [];
  for (let i = 0; i < times.length && points.length < AIR_HOURLY_POINTS; i += 1) {
    const point = hourlyPoint({ time: times.at(i), pm25: pm.at(i), usAqi: aqi.at(i) }, currentTime);
    if (point) {
      points.push(point);
    }
  }
  return points;
}

/**
 * Place names come from a third party, so treat them as untrusted text.
 * @param {unknown} value
 * @returns {string}
 */
function safeLabel(value) {
  const label = sanitizeLabel(value);
  return looksLikeInjection(label) ? '' : label;
}

/**
 * GET JSON from Open-Meteo, mapping any failure to an UpstreamApiError.
 * @param {AirDeps} deps
 * @param {string} url
 * @param {string} failureMessage
 * @returns {Promise<unknown>}
 */
async function getUpstream(deps, url, failureMessage) {
  try {
    return await fetchJsonWithRetry(deps.fetchImpl, url, deps.retry);
  } catch {
    throw new UpstreamApiError('upstream_error', failureMessage);
  }
}

/**
 * @param {import('../shared/types.js').GeocodeHit} hit first geocoder result
 * @returns {Place}
 */
function placeFromHit(hit) {
  return {
    name: safeLabel(hit.name) || PLACE_FALLBACK_NAME,
    region: safeLabel(hit.admin1),
    country: safeLabel(hit.country),
    lat: hit.latitude,
    lon: hit.longitude,
  };
}

/**
 * Look a city name up with the geocoder.
 * @param {AirDeps} deps
 * @param {string} city
 * @returns {Promise<Place>}
 */
async function geocodeCity(deps, city) {
  const query = new URLSearchParams({ name: city, count: '1', language: 'en', format: 'json' });
  const data = /** @type {{results?: import('../shared/types.js').GeocodeHit[]}|null} */ (
    await getUpstream(deps, `${GEOCODE_URL}?${query}`, 'The place lookup service did not respond.')
  );
  const hit = data?.results?.[0];
  if (!hit || !Number.isFinite(hit.latitude) || !Number.isFinite(hit.longitude)) {
    throw new NotFoundError('place_not_found', 'We could not find that place. Try a nearby city.');
  }
  return placeFromHit(hit);
}

/**
 * @param {AirDeps} deps
 * @param {{city: string} | {lat: number, lon: number}} location
 * @returns {Promise<Place>}
 */
function resolvePlace(deps, location) {
  if ('city' in location) {
    return geocodeCity(deps, location.city);
  }
  return Promise.resolve({
    name: COORDS_PLACE_NAME,
    region: '',
    country: '',
    lat: location.lat,
    lon: location.lon,
  });
}

/**
 * @param {Partial<import('../shared/types.js').CurrentReading>|undefined} cur the `current` block of an Open-Meteo response
 * @returns {cur is import('../shared/types.js').CurrentReading}
 */
const hasReading = (cur) => Boolean(cur) && Number.isFinite(cur?.us_aqi) && Number.isFinite(cur?.pm2_5) && typeof cur?.time === 'string';

/**
 * @param {Place} place
 * @returns {string} Open-Meteo air quality URL
 */
function airUrl(place) {
  const params = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    current: 'us_aqi,pm2_5,pm10',
    hourly: 'us_aqi,pm2_5',
    forecast_days: AIR_FORECAST_DAYS,
    timezone: 'auto',
  });
  return `${AIR_URL}?${params}`;
}

/**
 * @param {AirDeps} deps
 * @param {{city: string} | {lat: number, lon: number}} location
 */
async function fetchLiveAir(deps, location) {
  const place = await resolvePlace(deps, location);
  const data =
    /** @type {{current?: Partial<import('../shared/types.js').CurrentReading>, hourly?: {time?: string[], pm2_5?: number[], us_aqi?: number[]}}|null} */ (
      await getUpstream(deps, airUrl(place), 'The air quality service did not respond.')
    );
  const cur = data?.current;
  if (!hasReading(cur)) {
    throw new UpstreamApiError('no_reading', 'No current air quality reading for that place.');
  }
  const pm10 = typeof cur.pm10 === 'number' && Number.isFinite(cur.pm10) ? cur.pm10 : null;
  return {
    place,
    current: {
      aqi: Math.round(cur.us_aqi),
      pm25: cur.pm2_5,
      pm10,
      time: cur.time,
    },
    hourly: pickHourly(data?.hourly, cur.time),
    source: 'live',
    dataSource: AIR_SOURCE,
  };
}

/**
 * @param {{city: string} | {lat: number, lon: number}} location
 * @returns {string}
 */
function cacheKey(location) {
  if ('city' in location) {
    return `c:${location.city.toLowerCase()}`;
  }
  return `p:${location.lat.toFixed(COORDS_CACHE_DECIMALS)},${location.lon.toFixed(COORDS_CACHE_DECIMALS)}`;
}

/**
 * Load air quality for a validated location: { aqi } (manual), { city } or { lat, lon }.
 * Live results are cached; manual readings are computed directly.
 * @param {AirDeps} deps
 * @param {import('../shared/types.js').LocationInput} location
 */
export function loadAir(deps, location) {
  if ('aqi' in location) {
    return Promise.resolve({
      place: null,
      current: { aqi: location.aqi, pm25: aqiToPm25(location.aqi), pm10: null, time: null },
      hourly: [],
      source: 'manual',
      dataSource: MANUAL_SOURCE,
    });
  }
  return deps.airCache.getOrLoad(cacheKey(location), () => fetchLiveAir(deps, location));
}
