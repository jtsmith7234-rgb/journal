// demo.js — generates ~75 days of sample data (flagged demo:true) so Insights can be tested.
import { uid, dateKey, addDays, toast } from './util.js';
import * as db from './db.js';

function rng(seed) { return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const CALM_T = ['Slow morning, coffee on the porch. Spent an hour on the aquarium and it looked great.', 'Good tennis session with the family. Feeling loose and happy.', 'Cooked dinner, watched an episode, early night.', 'Quiet day. Cycled along the greenway and cleaned the filter.', 'Productive day: fixed a bug and shipped a small update.'];
const ANX_T = ['Big launch deadline today and my chest felt tight all afternoon. Worried about reviews.', 'Stayed up late gaming and scrolling the news. Woke up wired and on edge.', 'Skipped lunch, too much coffee, racing heart in the meeting. Everything felt urgent.', 'Argument about plans, couldn’t settle. Worried and restless tonight.', 'Deadline pressure on the project. Mind kept looping on what could go wrong.'];
const TAGS_CALM = ['aquarium', 'tennis', 'family', 'cycling', 'cooking'], TAGS_ANX = ['launch', 'work', 'worry', 'late-night'];
const SIT = ['Before a work meeting', 'Scrolling news at night', 'Thinking about launch', 'Driving home', 'Trying to fall asleep'];
const ACT = [['slow breathing', 3], ['walk', 2.5], ['5-4-3-2-1 grounding', 2], ['tennis / exercise', 3.5], ['music', 1], ['distraction', 0.5]];
const SENS = ['racing heart', 'tight chest', 'shallow breathing', 'stomach trouble', 'muscle tension', 'restlessness'];

export async function loadDemo() {
  await removeDemo();
  const r = rng(42), entries = [], checkins = [], factors = [], today = new Date();
  for (let i = 75; i >= 0; i--) {
    const day = addDays(today, -i), key = dateKey(day), anxious = r() < 0.32;
    const f = { dateKey: key, demo: true, updatedAt: day.toISOString(), custom: {},
      sleepHrs: +(anxious ? 5 + r() * 1.6 : 6.6 + r() * 1.6).toFixed(1), caffeineCups: anxious ? 3 + Math.floor(r() * 3) : Math.floor(r() * 3), caffeineAfter2pm: anxious ? r() < 0.7 : r() < 0.15,
      alcohol: r() < 0.15 ? 1 : 0, exercise: anxious ? pick(r, ['none', 'none', 'walk']) : pick(r, ['tennis', 'cycling', 'walk', 'run', 'none']), workStress: anxious ? 2 + Math.floor(r() * 2) : Math.floor(r() * 2),
      homeStress: anxious ? Math.floor(r() * 3.5) : Math.floor(r() * 2), skippedMeals: (() => { const x = r(); if (anxious ? x < 0.45 : x < 0.1) return [pick(r, ['breakfast', 'lunch', 'dinner'])].concat(anxious && r() < 0.4 ? ['lunch'] : []).filter((v, i, a) => a.indexOf(v) === i); return 'none'; })() };
    factors.push(f);
    if (r() < 0.8) { const t = new Date(day); t.setHours(8 + Math.floor(r() * 12), Math.floor(r() * 60));
      entries.push({ id: uid(), demo: true, createdAt: t.toISOString(), dateKey: key, title: '', text: pick(r, anxious ? ANX_T : CALM_T), mood: anxious ? 1 + Math.floor(r() * 3) : 3 + Math.floor(r() * 3),
        tags: [pick(r, anxious ? TAGS_ANX : TAGS_CALM)], favorite: r() < 0.08, photos: [], updatedAt: t.toISOString() });
      const e = entries[entries.length - 1]; e.title = e.text.split(/[.!?]/)[0].slice(0, 60);
      if (r() < 0.75) { const q = Math.max(1, Math.min(5, Math.round(f.sleepHrs - 3 + (r() - .5) * 1.4))), nm = (anxious ? r() < 0.3 : r() < 0.04), bad = nm || (anxious ? r() < 0.4 : r() < 0.08);
        e.dream = { quality: q, wakings: q <= 2 ? pick(r, ['once', 'several']) : pick(r, ['none', 'none', 'once']), type: nm ? 'nightmare' : bad ? 'bad' : pick(r, ['pleasant', 'neutral', 'strange', 'none']) };
        if (e.dream.type !== 'none' && r() < 0.6) e.dream.text = nm ? 'Being chased and unable to move.' : 'Something about the lake house and old friends.'; } }
    const n = anxious ? 1 + Math.floor(r() * 2.5) : r() < 0.12 ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const t = new Date(day); t.setHours(r() < 0.6 ? 15 + Math.floor(r() * 7) : 7 + Math.floor(r() * 8), Math.floor(r() * 60));
      const level = anxious ? 5 + Math.floor(r() * 5) : 2 + Math.floor(r() * 3), [action, drop] = pick(r, ACT);
      checkins.push({ id: uid(), demo: true, dateKey: key, timestamp: t.toISOString(), level, durationMin: 5 + Math.floor(r() * 40), situation: pick(r, SIT), sensations: [pick(r, SENS), pick(r, SENS)],
        thought: pick(r, ['What if it goes badly?', 'I can’t keep up.', 'Something is wrong.']), action, helped: drop > 2 ? 'yes' : drop > 1 ? 'some' : 'no', levelAfter: Math.max(0, Math.round(level - drop - r())) });
    }
  }
  await db.putMany('entries', entries); await db.putMany('checkins', checkins); await db.putMany('factors', factors);
  toast('Demo data loaded');
}
export async function removeDemo() {
  for (const s of ['entries', 'checkins', 'factors']) for (const x of await db.all(s)) if (x.demo) await db.del(s, s === 'factors' ? x.dateKey : x.id);
}
export async function hasDemo() { return (await db.all('entries')).some(e => e.demo) || (await db.all('checkins')).some(e => e.demo); }
