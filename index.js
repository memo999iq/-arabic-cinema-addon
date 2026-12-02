"use strict";

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const {
  addonBuilder,
  serveHTTP
} = require("stremio-addon-sdk");

const API_KEY = process.env.TMDB_API_KEY;
const PORT = Number(process.env.PORT || 7000);

if (!API_KEY) {
  throw new Error(
    "TMDB_API_KEY is missing. Add it to .env locally or Render environment variables."
  );
}

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/";
const STREAMS_FILE = path.join(__dirname, "streams.json");
const PAGE_SIZE = 20;

// Optional external stream provider. Configure these in Render environment.
const STREAM_PROVIDER_URL = process.env.STREAM_PROVIDER_URL;
const STREAM_PROVIDER_TOKEN = process.env.STREAM_PROVIDER_TOKEN;
const STREAM_PROVIDER_TIMEOUT = Number(
  process.env.STREAM_PROVIDER_TIMEOUT || 12000
);

// Countries commonly used for Arabic-language productions.
// TMDB country filtering is based on production/origin country, not spoken language.
const ARAB_COUNTRIES = [
  "DZ", "BH", "EG", "IQ", "JO", "KW", "LB", "LY",
  "MA", "MR", "OM", "PS", "QA", "SA", "SD", "SY",
  "TN", "AE", "YE"
];

const manifest = {
  id: "org.memo.arabic.cinema",
  version: "2.0.0",
  name: "Arabic Movies & Series",
  description:
    "كتالوج أفلام ومسلسلات من البلدان العربية. البيانات الوصفية مقدمة من TMDB.",
  resources: ["catalog", "meta", "stream"],
  types: ["movie", "series"],
  idPrefixes: ["ar_movie_", "ar_series_"],
  catalogs: [
    {
      type: "movie",
      id: "ar_movies_cat",
      name: "أفلام عربية",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "ar_series_cat",
      name: "مسلسلات عربية",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    }
  ]
};

const builder = new addonBuilder(manifest);

async function tmdb(endpoint, params = {}) {
  const url = new URL(`${TMDB_BASE}${endpoint}`);
  url.searchParams.set("api_key", API_KEY);
  url.searchParams.set("language", "ar-SA");

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `TMDB request failed (${response.status}): ${body.slice(0, 250)}`
    );
  }

  return response.json();
}

function makeId(type, tmdbId) {
  return `ar_${type}_${tmdbId}`;
}

function imageUrl(size, imagePath) {
  return imagePath ? `${TMDB_IMAGE_BASE}${size}${imagePath}` : undefined;
}

function toMeta(item, type) {
  const isMovie = type === "movie";
  const title = isMovie ? item.title : item.name;
  const releaseDate = isMovie ? item.release_date : item.first_air_date;

  return {
    id: makeId(type, item.id),
    type: isMovie ? "movie" : "series",
    name: title || "بدون عنوان",
    poster: imageUrl("w500", item.poster_path),
    background: imageUrl("w1280", item.backdrop_path),
    description: item.overview || "",
    releaseInfo: releaseDate ? releaseDate.slice(0, 4) : undefined,
    imdbRating:
      typeof item.vote_average === "number" && item.vote_average > 0
        ? item.vote_average.toFixed(1)
        : undefined
  };
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

async function getCatalog(type, search, page) {
  const endpointType = type === "movie" ? "movie" : "tv";
  let endpoint;
  const params = {
    page,
    include_adult: false
  };

  if (search) {
    // TMDB search endpoints do not support country filtering.
    // Search results are therefore language-localized but may include non-Arab productions.
    endpoint = `/search/${endpointType}`;
    params.query = search;
  } else {
    endpoint = `/discover/${endpointType}`;
    params.with_origin_country = ARAB_COUNTRIES.join("|");
    params.sort_by = "popularity.desc";
  }

  const data = await tmdb(endpoint, params);
  let items = data.results || [];

  // Keep verified, legally shareable classics visible even when their TMDB
  // popularity is too low to appear in the normal discovery ranking.
  if (!search && type === "movie" && page === 1) {
    const featuredIds = ["261676"]; // Aïn el Ghazal (1924), public-domain copy on Wikimedia Commons
    const featured = await Promise.all(featuredIds.map(async id => {
      try {
        return await tmdb(`/movie/${id}`);
      } catch (error) {
        console.error(`Featured movie ${id}:`, error.message);
        return null;
      }
    }));
    const featuredItems = featured.filter(Boolean);
    const seenIds = new Set(items.map(item => String(item.id)));
    items = [...featuredItems.filter(item => !seenIds.has(String(item.id))), ...items];
  }

  return {
    metas: items.map(item => toMeta(item, type))
  };
}

builder.defineCatalogHandler(async ({ type, extra = {} }) => {
  if (type !== "movie" && type !== "series") {
    return { metas: [] };
  }

  try {
    const search = typeof extra.search === "string"
      ? extra.search.trim()
      : "";
    const skip = parsePositiveInteger(extra.skip, 0);
    const page = Math.floor(skip / PAGE_SIZE) + 1;

    return await getCatalog(type, search, page);
  } catch (error) {
    console.error("Catalog handler:", error.message);
    return { metas: [] };
  }
});

async function getMovie(tmdbId) {
  const movie = await tmdb(`/movie/${tmdbId}`, {
    append_to_response: "credits"
  });

  const director = (movie.credits?.crew || [])
    .filter(person => person.job === "Director")
    .map(person => person.name);

  const cast = (movie.credits?.cast || [])
    .slice(0, 10)
    .map(person => person.name);

  return {
    ...toMeta(movie, "movie"),
    runtime: movie.runtime || undefined,
    genres: (movie.genres || []).map(genre => genre.name),
    director,
    cast
  };
}

async function getSeries(tmdbId) {
  const series = await tmdb(`/tv/${tmdbId}`);
  const seasons = (series.seasons || []).filter(
    season => season.season_number > 0
  );

  // Fetch season data in parallel. Failed individual seasons are skipped.
  const seasonResults = await Promise.all(
    seasons.map(async season => {
      try {
        return await tmdb(
          `/tv/${tmdbId}/season/${season.season_number}`
        );
      } catch (error) {
        console.error(
          `Season ${season.season_number} for series ${tmdbId}:`,
          error.message
        );
        return { episodes: [] };
      }
    })
  );

  const videos = [];

  for (const season of seasonResults) {
    for (const episode of season.episodes || []) {
      videos.push({
        id: `ar_series_${tmdbId}:${episode.season_number}:${episode.episode_number}`,
        title: episode.name || `الحلقة ${episode.episode_number}`,
        season: episode.season_number,
        episode: episode.episode_number,
        released: episode.air_date || undefined,
        overview: episode.overview || "",
        thumbnail: imageUrl("w500", episode.still_path)
      });
    }
  }

  return {
    ...toMeta(series, "series"),
    genres: (series.genres || []).map(genre => genre.name),
    videos
  };
}

builder.defineMetaHandler(async ({ type, id }) => {
  try {
    if (typeof id !== "string") return { meta: null };

    const movieMatch = id.match(/^ar_movie_(\d+)$/);
    const seriesMatch = id.match(/^ar_series_(\d+)$/);

    if (type === "movie" && movieMatch) {
      return { meta: await getMovie(movieMatch[1]) };
    }

    if (type === "series" && seriesMatch) {
      return { meta: await getSeries(seriesMatch[1]) };
    }

    return { meta: null };
  } catch (error) {
    console.error("Meta handler:", error.message);
    return { meta: null };
  }
});

function readStreams() {
  try {
    const raw = fs.readFileSync(STREAMS_FILE, "utf8");
    const data = JSON.parse(raw);

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("streams.json must contain a JSON object.");
    }

    return data;
  } catch (error) {
    console.error("Could not read streams.json:", error.message);
    return { movie: {}, series: {} };
  }
}

function youtubeIdFromUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.hostname === "youtu.be") {
      return parsed.pathname.split("/").filter(Boolean)[0] || null;
    }
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(parsed.hostname)) {
      if (parsed.pathname === "/watch") return parsed.searchParams.get("v");
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (["embed", "shorts", "live"].includes(parts[0])) return parts[1] || null;
    }
    return null;
  } catch {
    return null;
  }
}

function validStreamList(streams) {
  if (!Array.isArray(streams)) return [];

  return streams.filter(stream => {
    if (!stream || typeof stream !== "object") return false;
    if (typeof stream.ytId === "string" && stream.ytId.trim()) return true;
    const candidate = typeof stream.url === "string"
      ? stream.url
      : (typeof stream.externalUrl === "string" ? stream.externalUrl : "");
    if (!candidate) return false;

    try {
      const parsed = new URL(candidate);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }).map(stream => {
    const title = typeof stream.title === "string" && stream.title.trim()
      ? stream.title.trim()
      : (typeof stream.name === "string" && stream.name.trim()
        ? stream.name.trim()
        : "تشغيل مباشر");

    if (typeof stream.ytId === "string" && stream.ytId.trim()) {
      return { title, ytId: stream.ytId.trim() };
    }

    const candidate = typeof stream.url === "string"
      ? stream.url
      : stream.externalUrl;
    const ytId = youtubeIdFromUrl(candidate);
    if (ytId) return { title, ytId };

    if (typeof stream.url === "string") return { title, url: stream.url };
    return { title, externalUrl: stream.externalUrl };
  });
}

async function getProviderStreams(type, id) {
  if (!STREAM_PROVIDER_URL) return [];

  try {
    const url = new URL(STREAM_PROVIDER_URL);
    url.searchParams.set("type", type);
    url.searchParams.set("id", id);

    const headers = { accept: "application/json" };
    if (STREAM_PROVIDER_TOKEN) {
      headers.authorization = `Bearer ${STREAM_PROVIDER_TOKEN}`;
    }

    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(
        Number.isFinite(STREAM_PROVIDER_TIMEOUT) && STREAM_PROVIDER_TIMEOUT > 0
          ? STREAM_PROVIDER_TIMEOUT
          : 12000
      )
    });

    if (!response.ok) {
      throw new Error(`Provider returned HTTP ${response.status}`);
    }

    const data = await response.json();
    return validStreamList(data.streams);
  } catch (error) {
    console.error("Stream provider:", error.message);
    return [];
  }
}

builder.defineStreamHandler(async ({ type, id }) => {
  const database = readStreams();
  let localStreams = [];

  if (type === "movie") {
    const match = typeof id === "string"
      ? id.match(/^ar_movie_(\d+)$/)
      : null;

    if (!match) return { streams: [] };
    localStreams = validStreamList(database.movie?.[match[1]]);
  } else if (type === "series") {
    const match = typeof id === "string"
      ? id.match(/^ar_series_(\d+):(\d+):(\d+)$/)
      : null;

    if (!match) return { streams: [] };
    const key = `${match[1]}:${match[2]}:${match[3]}`;
    localStreams = validStreamList(database.series?.[key]);
  } else {
    return { streams: [] };
  }

  const providerStreams = await getProviderStreams(type, id);
  const seen = new Set();
  const streams = [...localStreams, ...providerStreams].filter(stream => {
    if (seen.has(stream.url)) return false;
    seen.add(stream.url);
    return true;
  });

  return { streams };
});

const addonInterface = builder.getInterface();

serveHTTP(addonInterface, { port: PORT });

console.log(`Arabic Movies & Series addon listening on port ${PORT}`);
