// src/services/tmdb.js
// Robust, tuned discover/search helpers for Movie Mood Matcher

const API = 'https://api.themoviedb.org/3';
const TMDB_KEY = import.meta.env.VITE_TMDB_KEY || '';

/*
  MOOD_MAP
  - Each key matches a mood the UI uses.
  - Values are partial discover params. We merge with safe defaults:
    - include_adult=false
    - sort_by defaults to popularity.desc (unless mood overrides)
    - vote_count.gte defaults to 25 (filters obscure entries)
  You can tweak thresholds (vote_count.gte / vote_average.gte) per mood.
*/
const MOOD_MAP = {
  happy:       { with_genres: '35,10751', sort_by: 'popularity.desc', 'vote_count.gte': 50 },
  romantic:    { with_genres: '10749,18', sort_by: 'vote_average.desc', 'vote_count.gte': 20 },
  horror:      { with_genres: '27',       sort_by: 'popularity.desc', 'vote_count.gte': 20 },
  thriller:    { with_genres: '53,9648',  sort_by: 'popularity.desc', 'vote_count.gte': 40 },
  'sci-fi':    { with_genres: '878,12,28',sort_by: 'popularity.desc', 'vote_count.gte': 30 },
  fantasy:     { with_genres: '14,12',    sort_by: 'popularity.desc', 'vote_count.gte': 20 },
  drama:       { with_genres: '18',       sort_by: 'vote_average.desc', 'vote_count.gte': 25 },
  comedy:      { with_genres: '35',       sort_by: 'popularity.desc', 'vote_count.gte': 30 },
  family:      { with_genres: '10751,16', sort_by: 'popularity.desc', 'vote_count.gte': 15 },
  mystery:     { with_genres: '9648,53',  sort_by: 'popularity.desc', 'vote_count.gte': 25 },
  animation:   { with_genres: '16',       sort_by: 'popularity.desc', 'vote_count.gte': 10 },
  documentary: { with_genres: '99',       sort_by: 'popularity.desc', 'vote_count.gte': 10 },
  adventure:   { with_genres: '12,28',    sort_by: 'popularity.desc', 'vote_count.gte': 30 },
  crime:       { with_genres: '80,53',    sort_by: 'popularity.desc', 'vote_count.gte': 30 },
  history:     { with_genres: '36',       sort_by: 'vote_count.desc', 'vote_count.gte': 20 },
  music:       { with_genres: '10402',    sort_by: 'popularity.desc', 'vote_count.gte': 10 },
  war:         { with_genres: '10752',    sort_by: 'popularity.desc', 'vote_count.gte': 20 },
  western:     { with_genres: '37',       sort_by: 'popularity.desc', 'vote_count.gte': 10 },
  nostalgic:   { primary_release_date_gte: '1970-01-01', primary_release_date_lte: '2005-12-31', sort_by: 'vote_count.desc', 'vote_count.gte': 40 },
  feelgood:    { with_genres: '35,10751,16', 'vote_average.gte': 6.5, sort_by: 'popularity.desc', 'vote_count.gte': 20 },
  bold:        { with_genres: '28,53',    sort_by: 'popularity.desc', 'vote_count.gte': 30 },
};

// keep UI list in same order as keys
export const MOODS = Object.keys(MOOD_MAP);

// --- Languages for filter (same as you had) ---
export const LANGS = [
  { code: '',    label: 'All languages' },
  { code: 'en',  label: 'English' },
  { code: 'hi',  label: 'Hindi' },
  { code: 'ta',  label: 'Tamil' },
  { code: 'te',  label: 'Telugu' },
  { code: 'ml',  label: 'Malayalam' },
  { code: 'kn',  label: 'Kannada' },
  { code: 'mr',  label: 'Marathi' },
  { code: 'bn',  label: 'Bengali' },
  { code: 'pa',  label: 'Punjabi' },
  { code: 'ur',  label: 'Urdu' },
  { code: 'ja',  label: 'Japanese' },
  { code: 'ko',  label: 'Korean' },
  { code: 'fr',  label: 'French' },
  { code: 'es',  label: 'Spanish' },
  { code: 'de',  label: 'German' },
  { code: 'it',  label: 'Italian' },
];

/* Helper: build query string from object, ignoring empty values */
function qs(params = {}) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    u.append(k, String(v));
  }
  return u.toString();
}

/* Guarded fetch: returns parsed JSON or null on error (logs only) */
async function guardedFetch(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn('TMDB fetch failed', res.status, url);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn('TMDB fetch error', e, url);
    return null;
  }
}

/**
 * discoverByMood
 * - mood: one of MOODS
 * - page: page number
 * - opts: { lang: 'en' } to prefer original language
 *
 * Returns { results: [], total_pages: 1, page: <n> }
 * Always resolves (never throws).
 */
// Replace discoverByMood with this in src/services/tmdb.js
export async function discoverByMood(mood = 'happy', page = 1, opts = {}) {
  if (!TMDB_KEY) {
    console.warn('VITE_TMDB_KEY not set — discoverByMood returning empty results.');
    return { results: [], total_pages: 1, page: 1 };
  }

  const baseParams = { api_key: TMDB_KEY, page, include_adult: false };
  const moodParams = { ...(MOOD_MAP[mood] || MOOD_MAP['happy']) };

  if (!moodParams.sort_by) moodParams.sort_by = 'popularity.desc';
  if (!('vote_count.gte' in moodParams)) moodParams['vote_count.gte'] = 25;

  const perLangMinVotes = {
    ml: 3, ta: 4, te: 4, hi: 6, kn: 3, mr: 3, bn: 3, pa: 3, ur: 3,
  };

  const lang = opts.lang || '';
  const langMinVotes = lang && perLangMinVotes[lang] ? perLangMinVotes[lang] : moodParams['vote_count.gte'];

  const useFast = !!opts.fast;

  const initialParams = {
    ...baseParams,
    ...moodParams,
    'vote_count.gte': useFast
      ? Math.max(1, Math.floor((lang ? langMinVotes : moodParams['vote_count.gte']) / 6))
      : (lang ? langMinVotes : moodParams['vote_count.gte']),
  };
  if (lang) initialParams.with_original_language = lang;

  async function tryParams(p) {
    const url = `${API}/discover/movie?${qs(p)}`;
    const d = await guardedFetch(url);
    const list = (d && Array.isArray(d.results)) ? d.results.filter(i => !!(i && i.title)) : [];
    return { list, data: d };
  }

  // 1. Fast attempt (if enabled)
  let { list: results, data } = await tryParams(initialParams);

  // 2. If fast + empty, try one slightly higher threshold
  if (useFast && (!results || results.length === 0)) {
    const midParams = { ...initialParams, 'vote_count.gte': Math.max(1, (initialParams['vote_count.gte'] || 1) * 3) };
    ({ list: results, data } = await tryParams(midParams));
  }

  // 3. Fallback (same as your current logic)
  if ((!results || results.length === 0) && initialParams.with_original_language) {
    let current = Number(initialParams['vote_count.gte'] || 1);
    const maxIter = useFast ? 3 : 6;
    for (let i = 0; i < maxIter && results.length === 0 && current > 1; i++) {
      current = Math.max(1, Math.floor(current / 2));
      initialParams['vote_count.gte'] = current;
      ({ list: results, data } = await tryParams(initialParams));
    }
  }

  // 4. Try without vote_count.gte
  if ((!results || results.length === 0) && initialParams.with_original_language) {
    const noVotes = { ...initialParams };
    delete noVotes['vote_count.gte'];
    ({ list: results, data } = await tryParams(noVotes));
  }

  // 5. Try each single genre
  if ((!results || results.length === 0) && moodParams.with_genres) {
    const genres = moodParams.with_genres.split(',').map(g => g.trim()).filter(Boolean);
    for (const g of genres) {
      const gp = { ...baseParams, with_genres: g, sort_by: moodParams.sort_by };
      if (lang) gp.with_original_language = lang;
      const attempt = await tryParams(gp);
      if (attempt.list && attempt.list.length > 0) {
        results = attempt.list; data = attempt.data; break;
      }
    }
  }

  // Language-filter preference (same as before)
  if (lang && Array.isArray(results) && results.length > 0) {
    const filtered = results.filter(r => r.original_language === lang);
    if (filtered.length > 0) results = filtered;
  }

  return {
    results: results || [],
    total_pages: (data && data.total_pages) || 1,
    page: (data && data.page) || page,
  };
}


/**
 * searchByTitle
 * - performs a title search. If you want language filtering do that in the caller (UI).
 * - returns shape { results, total_pages, page }
 */
export async function searchByTitle(query, page = 1) {
  if (!query || query.trim() === '') {
    return { results: [], total_pages: 1, page: 1 };
  }
  if (!TMDB_KEY) {
    console.warn('VITE_TMDB_KEY not set — searchByTitle returning empty results.');
    return { results: [], total_pages: 1, page: 1 };
  }

  const params = {
    api_key: TMDB_KEY,
    query: query.trim(),
    page,
    include_adult: false,
  };

  const url = `${API}/search/movie?${qs(params)}`;
  const data = await guardedFetch(url);
  if (!data) return { results: [], total_pages: 1, page };

  // If caller wants language filtering they already do it; we keep behavior identical.
  const cleaned = (data.results || []).filter(item => !!(item && (item.title || item.name)));

  return {
    results: cleaned,
    total_pages: data.total_pages || 1,
    page: data.page || page,
  };
}
