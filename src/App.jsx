import { useEffect, useMemo, useRef, useState } from 'react';
import { discoverByMood, searchByTitle, MOODS, LANGS } from './services/tmdb';
import { login, logout, watchAuth } from './services/firebase';
import { toggleWatch, watchWatchlist } from './services/watchlist';

/* small inline icons */
const IconPlay = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"><path d="M5 3v18l15-9L5 3z" fill="currentColor"/></svg>
);
const IconInfo = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"><path d="M11 10h2v6h-2zM12 7a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5z" fill="currentColor"/></svg>
);
const IconStar = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"><path d="M12 .587l3.668 7.431L24 9.748l-6 5.847L19.335 24 12 19.771 4.665 24 6 15.595 0 9.748l8.332-1.73L12 .587z" fill="currentColor"/></svg>
);

/* shimmer keyframes string used inline */
const shimmerKeyframes = `
@keyframes shimmer {
  0% { background-position: -400px 0; }
  100% { background-position: 400px 0; }
}`;

/* Poster component - shows shimmer until image loads. onClick opens modal only. */
function Poster({ src, alt, height = 240, onClick }) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
   

  return (
    <div
      // ensure container doesn't change size or transform on hover/focus
      style={{
        position: 'relative',
        borderRadius: 8,
        overflow: 'hidden',
        cursor: onClick ? 'pointer' : 'default',
        transform: 'none',
        WebkitTransform: 'none',
        willChange: 'opacity',
        userSelect: 'none'
      }}
      onClick={onClick}
      aria-hidden={onClick ? 'false' : 'true'}
    >
      <style>{shimmerKeyframes}</style>

      {!loaded && !errored && (
        <div aria-hidden style={{
          position: 'absolute', inset: 0, zIndex: 1,
          background: 'linear-gradient(90deg,#111,#1b1b1b,#111)',
          backgroundSize: '400px 100%',
          animation: 'shimmer 1.1s linear infinite'
        }} />
      )}

      {src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
          style={{
            width: '100%',
            height,
            objectFit: 'cover',
            display: 'block',
            transition: 'opacity .22s ease',
            opacity: loaded ? 1 : 0,
            transform: 'none',
            WebkitTransform: 'none',
            userSelect: 'none',
            pointerEvents: 'auto'
          }}
        />
      ) : (
        <div style={{ width: '100%', height, background: '#1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888' }}>No poster</div>
      )}

      {errored && (
        <div style={{
          position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#bdbdbd', background: 'linear-gradient(180deg,#111,#1a1a1a)', zIndex: 2
        }}>Poster unavailable</div>
      )}
    </div>
  );
}

/* Movie details modal - also loads trailers (TMDB -> fallback to YouTube API search) */
/* Movie details modal - also loads trailers (TMDB -> fallback to YouTube API search)
   REPLACEMENT: if no TMDB trailer and no YT API result, opening "Watch Trailer"
   will open a new tab with a YouTube search for "<movie.title> trailer". */
function MovieModal({ movie, onClose, savedIds, handleToggle }) {
  const [tab, setTab] = useState('overview');
  const [embedUrl, setEmbedUrl] = useState('');
  const [loadingTrailer, setLoadingTrailer] = useState(true);
  const [showTrailer, setShowTrailer] = useState(false);
  const [errText, setErrText] = useState('');

  useEffect(() => {
    let cancelled = false;
    setEmbedUrl('');
    setLoadingTrailer(true);
    setShowTrailer(false);
    setErrText('');

    async function findTrailer() {
      try {
        const key = import.meta.env.VITE_TMDB_KEY;
        if (key) {
          try {
            const r = await fetch(`https://api.themoviedb.org/3/movie/${movie.id}/videos?api_key=${key}`);
            const d = await r.json();
            if (!cancelled && d && Array.isArray(d.results)) {
              const trailer = d.results.find(v => v.type === 'Trailer' && v.site === 'YouTube') || d.results.find(v => v.site === 'YouTube');
              if (trailer?.key) {
                setEmbedUrl(`https://www.youtube.com/embed/${trailer.key}?rel=0&modestbranding=1`);
                setLoadingTrailer(false);
                return;
              }
            }
          } catch (e) { /* continue to fallback */ }
        }

        // fallback: optional YouTube Data API (if you provide VITE_YOUTUBE_KEY)
        const ytKey = import.meta.env.VITE_YOUTUBE_KEY;
        if (ytKey) {
          try {
            const q = encodeURIComponent(`${movie.title} official trailer`);
            const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${q}&key=${ytKey}&type=video&maxResults=1`;
            const rr = await fetch(url);
            const dd = await rr.json();
            if (!cancelled && dd?.items?.length) {
              const vid = dd.items[0].id.videoId;
              setEmbedUrl(`https://www.youtube.com/embed/${vid}?rel=0&modestbranding=1`);
              setLoadingTrailer(false);
              return;
            }
          } catch (e) { /* can't fetch youtube */ }
        }

        if (!cancelled) {
          setErrText('Trailer not found on TMDB or YouTube (optional API).');
          setLoadingTrailer(false);
        }
      } finally {
        if (!cancelled) setLoadingTrailer(false);
      }
    }

    findTrailer();
    return () => { cancelled = true; };
  }, [movie.id]);

  useEffect(() => {
    function key(e) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  // NEW: unified handler for the "Watch Trailer / Search YouTube" action
  function handleWatchClick(e) {
    // If we already have an embed URL, show the embedded trailer in the modal
    if (embedUrl) {
      setTab('trailer');
      setShowTrailer(true);
      return;
    }

    // If embedUrl not available and we've finished checking (loadingTrailer === false),
    // open a YouTube search in a new tab for "<movie title> trailer"
    if (!embedUrl && !loadingTrailer) {
      const query = encodeURIComponent(`${movie.title} trailer`);
      const ytSearchUrl = `https://www.youtube.com/results?search_query=${query}`;
      // open in new tab, safe opener flags
      window.open(ytSearchUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    // If still loading, do nothing (button should reflect "Checking trailer…")
  }

  return (
    <div onClick={onClose} role="dialog" aria-modal style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
      <div onClick={(ev) => ev.stopPropagation()} style={{ width: '100%', maxWidth: 940, background: '#0d0d0e', borderRadius: 12, overflow: 'hidden', boxShadow: '0 30px 60px rgba(0,0,0,0.6)' }}>
        <div style={{ display: 'flex', gap: 18, padding: 18, flexWrap: 'wrap' }}>
          <img src={movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : ''} alt={movie.title} style={{ width: 260, borderRadius: 8, objectFit: 'cover' }} />
          <div style={{ flex: 1, minWidth: 240 }}>
            <h2 style={{ margin: 0 }}>{movie.title}</h2>
            <div style={{ marginTop: 8, color: '#c0c8cf' }}>{movie.release_date || 'N/A'} • {movie.vote_average ? `⭐ ${movie.vote_average}` : '—'}</div>
            <p style={{ marginTop: 12, color: '#d6dbe0', lineHeight: 1.45 }}>{movie.overview || 'No description available.'}</p>

            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                onClick={handleWatchClick}
                style={{ padding: '8px 12px', borderRadius: 8, background: embedUrl ? 'linear-gradient(90deg,#ff4e50,#f9d423)' : '#444', color: '#fff', border: 'none', fontWeight: 700, cursor: loadingTrailer ? 'default' : 'pointer' }}
                disabled={loadingTrailer && !embedUrl}
                title={embedUrl ? 'Watch trailer' : (!loadingTrailer ? 'Search YouTube in new tab' : 'Checking for trailer...')}
              >
                {loadingTrailer ? 'Checking trailer…' : (embedUrl ? '▶ Watch Trailer' : '🔎 Search YouTube')}
              </button>

              <button
                onClick={() => handleToggle(movie)}
                style={{
                  padding: '8px 12px', borderRadius: 8,
                  background: savedIds.has(String(movie.id)) ? 'linear-gradient(135deg,#2fb14e,#188a2a)' : 'linear-gradient(90deg,#ff4e50,#f9d423)',
                  border: 'none', color: '#fff', fontWeight: 700, cursor: 'pointer'
                }}
              >
                {savedIds.has(String(movie.id)) ? '✅ Added' : '⭐ Save'}
              </button>

              <button onClick={onClose} style={{ padding: '8px 12px', borderRadius: 8, background: '#333', color: '#fff', border: 'none' }}>Close</button>
            </div>

            {errText && <div style={{ marginTop: 10, color: '#f8b3b3' }}>{errText}</div>}
          </div>
        </div>

        {/* tabs */}
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.03)', padding: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <button onClick={() => setTab('overview')} style={{ padding: '8px 12px', borderRadius: 8, background: tab === 'overview' ? '#1a1a1a' : 'transparent', color: '#fff', border: 'none', cursor: 'pointer' }}>Overview</button>
            <button onClick={() => setTab('trailer')} style={{ padding: '8px 12px', borderRadius: 8, background: tab === 'trailer' ? '#1a1a1a' : 'transparent', color: '#fff', border: 'none', cursor: 'pointer' }}>Trailer</button>
            <div style={{ flex: 1 }} />
          </div>

          <div style={{ marginTop: 12 }}>
            {tab === 'overview' && <div style={{ color: '#d6dbe0' }}><p style={{ margin: 0 }}>{movie.overview || 'No overview.'}</p></div>}
            {tab === 'trailer' && (
              <div>
                {loadingTrailer && <div style={{ color: '#bdbdbd' }}>Looking for trailer…</div>}
                {!loadingTrailer && embedUrl && showTrailer && (
                  <div style={{ position: 'relative', paddingTop: '56.25%' }}>
                    <iframe title="Trailer" src={embedUrl + '&autoplay=1&mute=1'} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} frameBorder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
                  </div>
                )}
                {!loadingTrailer && !embedUrl && <div style={{ color: '#bdbdbd' }}>No trailer found on TMDB or via YouTube API — clicking "Search YouTube" will open a search results tab.</div>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


/* Main App - minimal UI changes: hamburger hidden when open, sidebar fully off-screen when closed */
export default function App() {
  const [user, setUser] = useState(null);
  const [mood, setMood] = useState('happy');
  const [query, setQuery] = useState('');
  const [lang, setLang] = useState(() => localStorage.getItem('preferredLang') || '');
  const [page, setPage] = useState(1);
  const [movies, setMovies] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [watchlist, setWatchlist] = useState([]);

  const [selectedMovie, setSelectedMovie] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // view: 'home' | 'watchlist'
  const [view, setView] = useState('home');

  useEffect(() => {
    // Ensure consistent background + prevent page-level scrolling
    document.documentElement.style.boxSizing = 'border-box';
    document.body.style.margin = '0';

    // fix background so it doesn't move/enlarge
    document.documentElement.style.background = '#0b0b0d';
    document.body.style.background = '#0b0b0d';

    // prevent body scroll; we'll make the content container scrollable
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => watchAuth(setUser), []);
  useEffect(() => {
    if (!user) { setWatchlist([]); return; }
    return watchWatchlist(user.uid, setWatchlist);
  }, [user]);

  const savedIds = useMemo(() => new Set(watchlist.map(w => String(w.movieId))), [watchlist]);

  async function loadData({ reset = false, pageNumber } = {}) {
    setLoading(true);
    setError('');
    try {
      const p = reset ? 1 : (pageNumber ?? page);
      let data = query.trim() ? await searchByTitle(query.trim(), p) : await discoverByMood(mood || 'happy', p, { lang });
      if (query.trim() && lang) {
        data = { ...data, results: (data.results || []).filter(r => r.original_language === lang) };
      }
      setTotalPages(data.total_pages || 1);
      if (reset) {
        setMovies(data.results || []); setPage(1);
      } else {
        setMovies(prev => [...prev, ...(data.results || [])]); setPage(p);
      }
    } catch (e) {
      console.error(e);
      setError('Could not load movies. Check your TMDB key or try again.');
      if (reset) { setMovies([]); setTotalPages(1); setPage(1); }
    } finally {
      setLoading(false);
    }
  }

  
  useEffect(() => { setQuery(''); loadData({ reset: true, fast: true }); }, [mood]);
  useEffect(() => { localStorage.setItem('preferredLang', lang); loadData({ reset: true }); }, [lang]);

  const tRef = useRef();
  function onSearchChange(v) { setQuery(v); setMood(''); clearTimeout(tRef.current); tRef.current = setTimeout(() => loadData({ reset: true }), 200); }

  async function handleToggle(movie) {
    if (!user) { await login(); return; }
    try {
      await toggleWatch(user.uid, movie, mood || 'search');
    } catch (e) {
      console.error('toggleWatch error', e);
    }
  }

  const canLoadMore = page < totalPages;

  // background image style (fixed, not enlarging)
  const pageStyle = {
    minHeight: '100vh',
    color: '#eee',

    /* Background image from public folder */
    backgroundImage: "linear-gradient(rgba(0,0,0,0.4), rgba(0,0,0,0.4)),url('/background.png')",
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundAttachment: 'fixed',
    backgroundRepeat: 'no-repeat',

    /* Optional: dark overlay to make text readable */
    backgroundColor: 'rgba(0,0,0,0.55)',
  };

  // content container is the scrolling area (text/cards scroll here)
  const contentStyle = {
    position: 'relative',
    zIndex: 1,
    maxHeight: '100vh',
    overflowY: 'auto',
    WebkitOverflowScrolling: 'touch',
    paddingRight: 12, // avoid tiny right-edge artifacts from scrollbars
  };

  // FIXED hamburger (always accessible) - we'll render it only when sidebar is closed
  const fixedHamburgerStyle = {
    position: 'fixed',
    top: 16,
    left: 16,
    zIndex: 240,
    width: 44,
    height: 44,
    borderRadius: 10,
    border: 'none',
    background: 'rgba(0,0,0,0.55)',
    color: '#fff',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  };

  return (
    <div style={pageStyle}>
      <style>{shimmerKeyframes}</style>

      {/* dark overlay to keep text readable */}
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(5,5,6,0.56)', zIndex: 0, pointerEvents: 'none' }} />

      {/* Fixed Hamburger (render only when sidebar is closed) */}
      {!sidebarOpen && (
        <button
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
          style={fixedHamburgerStyle}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ width: 18, height: 2, background: '#fff', display: 'block', borderRadius: 2 }} />
            <span style={{ width: 18, height: 2, background: '#fff', display: 'block', borderRadius: 2 }} />
            <span style={{ width: 18, height: 2, background: '#fff', display: 'block', borderRadius: 2 }} />
          </div>
        </button>
      )}

      {/* Sidebar (left sliding / fixed & sticky)
          IMPORTANT: use '-100%' when closed to avoid any leftover sliver on small screens */}
      <div
        aria-hidden={!sidebarOpen}
        style={{
          position: 'fixed',
          top: 0,
          left: sidebarOpen ? 0 : '-100%',
          width: 360,
          maxWidth: '82vw',
          height: '100vh',
          background: 'linear-gradient(180deg,#0f0f10,#090909)',
          boxShadow: sidebarOpen ? '2px 0 24px rgba(0,0,0,0.6)' : 'none',
          zIndex: 220,
          transition: 'left 260ms cubic-bezier(.2,.9,.3,1)',
          padding: 18,
          overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>☰ Menu</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => { setSidebarOpen(false); }} style={{ padding: '6px 10px', borderRadius: 8, border: 'none', background: '#333', color: '#fff' }}>Close</button>
          </div>
        </div>

        <div style={{ marginTop: 8 }}>
          <button
            onClick={() => { setView('watchlist'); setSidebarOpen(false); }}
            style={{ display: 'block', width: '100%', padding: '8px 12px', border: 'none', borderRadius: 8, background: 'linear-gradient(90deg,#ff4e50,#f9d423)', color: '#111', fontWeight: 700, marginBottom: 12 }}
          >
            My Watchlist
          </button>

          <div style={{ marginTop: 6, color: '#bdbdbd', fontSize: 13 }}>
            Open watchlist to view saved movies.
          </div>
        </div>

        <div style={{ marginTop: 18, color: '#8b8f94', fontSize: 13 }}>Signed in as: {user ? (user.displayName || user.email) : 'Guest'}</div>
      </div>

      {/* overlay behind sidebar so clicking outside closes it; important zIndex < sidebar but > content */}
      {sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 210, background: 'rgba(0,0,0,0.36)' }} />
      )}

      {/* SCROLLABLE CONTENT CONTAINER */}
      <div style={contentStyle}>
        {/* header */}
        <header style={{ background: 'transparent', borderBottom: '1px solid rgba(255,255,255,0.02)', position: 'relative', zIndex: 10 }}>
          <div style={{ maxWidth: 'min(1400px, 100%)', margin: '0 auto', padding: '18px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 30, color: '#ff7d3a' }}>🎬 Movie Mood Matcher</h1>
                <div style={{ color: '#bfc7cf', fontSize: 13 }}>Find films that match your vibe — search, save, and watch trailers.</div>
              </div>
            </div>

            <div>
              {user ? (
                <>
                  <span style={{ marginRight: 12 }}>Hi, {user.displayName || 'User'}</span>
                  <button onClick={logout} style={{ padding: '8px 12px', borderRadius: 8, background: 'linear-gradient(90deg,#ff4e50,#f9d423)', border: 'none', fontWeight: 700 }}>Logout</button>
                </>
              ) : (
                <button onClick={login} style={{ padding: '8px 12px', borderRadius: 8, background: 'linear-gradient(90deg,#ff4e50,#f9d423)', border: 'none', fontWeight: 700 }}>Login with Google</button>
              )}
            </div>
          </div>
        </header>

        {/* hero & controls */}
        <section style={{ maxWidth: 'min(1400px, 100%)', margin: '18px auto', padding: '0 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0 }}>Movies that match your mood</h2>
              <p style={{ margin: '6px 0 0 0', color: '#bfc7cf' }}>Select a mood or search a title — curated suggestions.</p>
            </div>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <label style={{ color: '#bfc7cf' }}>Language</label>
              <select value={lang} onChange={(e) => { setLang(e.target.value); localStorage.setItem('preferredLang', e.target.value); }} style={{ padding: 8, borderRadius: 8, background: '#121212', color: '#fff' }}>
                {LANGS.map(({ code, label }) => <option key={code || 'all'} value={code}>{label}</option>)}
              </select>
            </div>
          </div>

          <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {MOODS.map(m => (
                <button key={m} onClick={() => { setMood(m); setView('home'); }} style={{
                  padding: '8px 12px', borderRadius: 20, border: m === mood ? '1px solid #ddd' : '1px solid rgba(255,255,255,0.06)',
                  background: m === mood ? '#fff' : '#111', color: m === mood ? '#000' : '#fff', cursor: 'pointer', fontWeight: 700, textTransform: 'capitalize'
                }}>{m}</button>
              ))}
            </div>

            <div style={{ flex: 1 }} />
            <div style={{ minWidth: 320, flexBasis: 320 }}>
              <input value={query} onChange={(e) => onSearchChange(e.target.value)} placeholder="Search movies by title…" style={{ width: '100%', padding: 12, borderRadius: 10, border: '1px solid rgba(255,255,255,0.03)', background: '#0f0f10', color: '#fff' }} />
            </div>
          </div>
        </section>

        {/* error */}
        {error && <div style={{ maxWidth: 'min(1400px, 100%)', margin: '12px auto', padding: 12, borderRadius: 8, background: '#401010', color: '#ffd9d9' }}>{error}</div>}

        {/* MAIN CONTENT: either HOME grid or WATCHLIST page */}
        <main style={{ maxWidth: 'min(1400px, 100%)', margin: '18px auto', padding: '0 24px 48px' }}>
          {view === 'home' && (
            <>
              {loading && movies.length === 0 && <div style={{ color: '#bdbdbd' }}>Loading…</div>}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 16 }}>
                {movies.map(m => {
                  const isSaved = savedIds.has(String(m.id));
                  return (
                    <article key={m.id} style={{ borderRadius: 8, background: '#0f0f10', border: '1px solid rgba(255,255,255,0.03)', overflow: 'hidden', position: 'relative' }}>
                      {/* Poster opens modal only */}
                      <div style={{ position: 'relative' }}>
                        <Poster src={m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : ''} alt={m.title} height={240} onClick={() => setSelectedMovie(m)} />

                        {/* overlay buttons (stopPropagation to prevent poster click) */}
                        <div style={{ position: 'absolute', top: 8, right: 8, display: 'flex', gap: 8 }}>
                          <button
                            onClick={(e) => { e.stopPropagation(); setSelectedMovie(m); }}
                            title="Open details/trailer"
                            style={{ pointerEvents: 'auto', padding: 8, borderRadius: 999, border: 'none', background: 'rgba(0,0,0,0.55)', color: '#fff', cursor: 'pointer' }}
                          ><IconInfo /></button>

                          <button
                            onClick={(e) => { e.stopPropagation(); /* open trailer quickly */ setSelectedMovie(m); }}
                            title="Play trailer"
                            style={{ pointerEvents: 'auto', padding: 8, borderRadius: 999, border: 'none', background: 'rgba(0,0,0,0.55)', color: '#fff', cursor: 'pointer' }}
                          ><IconPlay /></button>

                          <button
                            onClick={(e) => { e.stopPropagation(); handleToggle(m); }}
                            title={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
                            style={{ pointerEvents: 'auto', padding: 8, borderRadius: 999, border: 'none', background: isSaved ? 'linear-gradient(135deg,#2fb14e,#188a2a)' : 'rgba(0,0,0,0.55)', color: '#fff', cursor: 'pointer' }}
                          ><IconStar /></button>
                        </div>
                      </div>

                      <div style={{ padding: 10 }}>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{m.title}</div>
                        <div style={{ color: '#9aa4ad', fontSize: 12, marginTop: 6 }}>⭐ {m.vote_average ?? '—'}</div>
                        <div style={{ marginTop: 8 }}>
                          <button onClick={() => handleToggle(m)} style={{
                            width: '100%', padding: '8px 0', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700,
                            color: '#fff', background: isSaved ? 'linear-gradient(135deg,#2fb14e,#188a2a)' : '#2b2b2b'
                          }}>{isSaved ? '✅ Added to Watchlist' : '⭐ Save to Watchlist'}</button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
                {canLoadMore && !loading && <button onClick={() => loadData({ pageNumber: page + 1 })} style={{ padding: '10px 16px', borderRadius: 8, background: '#222', color: '#fff', border: '1px solid rgba(255,255,255,0.03)' }}>Load more</button>}
                {loading && movies.length > 0 && <div style={{ color: '#bdbdbd' }}>Loading…</div>}
              </div>
            </>
          )}

          {view === 'watchlist' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 style={{ margin: 0 }}>⭐ Your Watchlist ({watchlist.length})</h2>
                <div>
                  <button onClick={() => setView('home')} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: '#333', color: '#fff' }}>Back</button>
                </div>
              </div>

              {!user && <div style={{ color: '#bdbdbd' }}>Login to save items.</div>}
              {user && watchlist.length === 0 && <div style={{ color: '#bdbdbd' }}>No items yet.</div>}
              {user && watchlist.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 14 }}>
                  {watchlist.map(w => (
                    <div key={w.movieId} style={{ borderRadius: 8, overflow: 'hidden', background: '#0f0f10', border: '1px solid rgba(255,255,255,0.03)' }}>
                      {w.posterPath ? <img src={`https://image.tmdb.org/t/p/w342${w.posterPath}`} alt={w.title} style={{ width: '100%', height: 220, objectFit: 'cover' }} /> : <div style={{ height: 220, background: '#222' }} />}
                      <div style={{ padding: 8 }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{w.title}</div>
                        <div style={{ fontSize: 12, color: '#9aa4ad' }}>Mood: {w.mood}</div>
                        <div style={{ marginTop: 8 }}>
                          <button onClick={() => setSelectedMovie({ id: w.movieId, title: w.title, poster_path: w.posterPath })} style={{ padding: '8px 10px', borderRadius: 6, border: 'none', background: '#222', color: '#fff' }}>View</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {selectedMovie && <MovieModal movie={selectedMovie} onClose={() => setSelectedMovie(null)} savedIds={savedIds} handleToggle={handleToggle} />}
    </div>
  );
}