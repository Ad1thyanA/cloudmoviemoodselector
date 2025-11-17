import { db } from './firebase';
import { doc, getDoc, setDoc, deleteDoc, onSnapshot, collection, orderBy, query } from 'firebase/firestore';

export async function toggleWatch(uid, movie, mood) {
  const ref = doc(db, `users/${uid}/watchlist/${movie.id}`);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await deleteDoc(ref);
    return { removed: true };
  } else {
    await setDoc(ref, {
      movieId: movie.id,
      title: movie.title,
      posterPath: movie.poster_path,
      voteAvg: movie.vote_average,
      addedAt: Date.now(),
      mood,
    }, { merge: true });
    return { added: true };
  }
}

export function watchWatchlist(uid, cb) {
  const q = query(collection(db, `users/${uid}/watchlist`), orderBy('addedAt', 'desc'));
  return onSnapshot(q, s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))));
}
