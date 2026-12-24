/** Average cleanliness and overall ratings (1 decimal), or nulls when there are none. */
export function summarizeReviews(reviews) {
  const count = reviews.length;
  if (count === 0) return { count: 0, cleanliness: null, overall: null };
  const avg = (key) => Math.round((reviews.reduce((sum, r) => sum + Number(r[key]), 0) / count) * 10) / 10;
  return { count, cleanliness: avg('cleanliness'), overall: avg('overall') };
}

/** "★★★★☆" for a rating from 0–5 (rounded to the nearest star). */
export function stars(value) {
  const n = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

export const RATING_WORDS = ['', 'Awful', 'Poor', 'Okay', 'Good', 'Excellent'];
