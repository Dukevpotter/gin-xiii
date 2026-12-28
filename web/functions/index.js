// Push notifications for Gin XIII (Android app and web browsers, via Web Push).
//  - Table invites: "Duke started a table and asked you to join"
//  - Your turn / your deal, when the game moves to you
// Each phone's push subscription is saved on that person's private account record (members/{uid}.push).
const { onDocumentUpdated, onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');
const webpush = require('web-push');

admin.initializeApp();
const db = admin.firestore();
const VAPID_PUBLIC = defineSecret('VAPID_PUBLIC');
const VAPID_PRIVATE = defineSecret('VAPID_PRIVATE');

async function pushTo(uid, payload) {
  if (!uid || uid.startsWith('bot-')) return;
  const ref = db.doc('members/' + uid);
  const snap = await ref.get();
  const subs = (snap.exists && snap.data().push) || [];
  const dead = [];
  await Promise.all(subs.map(async s => {
    try { await webpush.sendNotification(JSON.parse(s), JSON.stringify(payload), { TTL: 3600, urgency: 'high' }); }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) dead.push(s); else console.warn('push failed', uid, e && e.statusCode); }
  }));
  if (dead.length) await ref.update({ push: admin.firestore.FieldValue.arrayRemove(...dead) });
  // iPhone app: Firebase Cloud Messaging -> Apple push
  const tokens = (snap.exists && snap.data().fcm) || [];
  if (tokens.length) {
    try {
      const r = await admin.messaging().sendEachForMulticast({ tokens,
        notification: { title: payload.title, body: payload.body },
        data: { url: payload.url || '/' },
        apns: { headers: { 'apns-collapse-id': (payload.tag || 'gin13').slice(0, 64) }, payload: { aps: { sound: 'default' } } } });
      const bad = [];
      r.responses.forEach((x, i) => { const c = x.error && x.error.code; if (c === 'messaging/registration-token-not-registered' || c === 'messaging/invalid-registration-token') bad.push(tokens[i]); else if (x.error) console.warn('fcm failed', uid, c); });
      if (bad.length) await ref.update({ fcm: admin.firestore.FieldValue.arrayRemove(...bad) });
    } catch (e) { console.warn('fcm error', uid, e && e.message); }
  }
}

exports.gamePush = onDocumentUpdated({ document: 'games/{id}', secrets: [VAPID_PUBLIC, VAPID_PRIVATE], region: 'us-central1', retry: false }, async ev => {
  const b = ev.data.before.data() || {}, a = ev.data.after.data() || {};
  const id = ev.params.id, table = a.name || 'a table';
  webpush.setVapidDetails('mailto:duke@apotheosisconsulting.io', VAPID_PUBLIC.value(), VAPID_PRIVATE.value());
  const jobs = [];

  // New invites while the table is seating players
  if (a.status === 'lobby') {
    const had = new Set(b.invited || []);
    const host = a.hostName || (a.nicks && a.nicks[a.hostId]) || 'Someone';
    for (const u of a.invited || []) {
      if (had.has(u) || (a.members || []).includes(u)) continue;
      jobs.push(pushTo(u, { title: 'Gin XIII', body: `${host} started a table and asked you to join: ${table}`, url: '/#game-' + id, tag: 'invite-' + id }));
    }
  }

  // The game moved to someone: their turn, or their deal
  const players = a.players || [];
  const turnUid = a.status === 'playing' ? players[a.turn] : a.status === 'handover' ? players[((a.dealer || 0) + 1) % players.length] : null;
  const prevUid = b.status === 'playing' ? (b.players || [])[b.turn] : b.status === 'handover' ? (b.players || [])[((b.dealer || 0) + 1) % (b.players || [1]).length] : null;
  const isBot = u => !!(a.bots && a.bots[u]);
  if (turnUid && !isBot(turnUid) && (turnUid !== prevUid || a.status !== b.status || a.handNo !== b.handNo)) {
    const body = a.status === 'handover' ? `Your deal at ${table}` : `Your turn at ${table}`;
    jobs.push(pushTo(turnUid, { title: 'Gin XIII', body, url: '/#game-' + id, tag: 'turn-' + id }));
  }
  await Promise.all(jobs);
});

// Table chat: a message with @Name sends that person a notification (only people at the table can be named).
exports.chatMention = onDocumentCreated({ document: 'games/{id}/chat/{m}', secrets: [VAPID_PUBLIC, VAPID_PRIVATE], region: 'us-central1', retry: false }, async ev => {
  const m = ev.data && ev.data.data(); if (!m || !Array.isArray(m.to) || !m.to.length) return;
  const id = ev.params.id, g = (await db.doc('games/' + id).get()).data() || {};
  const players = new Set(g.players || []), from = (g.nicks && g.nicks[m.uid]) || 'Someone', table = g.name || 'your table';
  webpush.setVapidDetails('mailto:duke@apotheosisconsulting.io', VAPID_PUBLIC.value(), VAPID_PRIVATE.value());
  const text = String(m.text || '').slice(0, 140);
  await Promise.all([...new Set(m.to)].filter(u => u !== m.uid && players.has(u)).map(async u => {
    const mem = await db.doc('members/' + u).get();
    if (mem.exists && (mem.data().blocked || []).includes(m.uid)) return; // they blocked the sender
    return pushTo(u, { title: `${from} at ${table}`, body: text, url: '/#game-' + id, tag: 'chat-' + id });
  }));
});

// A chat message was reported: tell the owner right away so it can be reviewed within a day.
const OWNER_EMAIL = 'duke.v.potter@gmail.com';
exports.reportAlert = onDocumentCreated({ document: 'reports/{r}', secrets: [VAPID_PUBLIC, VAPID_PRIVATE], region: 'us-central1', retry: false }, async ev => {
  const r = ev.data && ev.data.data(); if (!r) return;
  try {
    const owner = await admin.auth().getUserByEmail(OWNER_EMAIL);
    webpush.setVapidDetails('mailto:duke@apotheosisconsulting.io', VAPID_PUBLIC.value(), VAPID_PRIVATE.value());
    await pushTo(owner.uid, { title: 'Gin XIII: chat message reported', body: String(r.text || '').slice(0, 140), url: '/', tag: 'report-' + ev.params.r });
  } catch (e) { console.warn('report alert failed', e && e.message); }
});

// ---- Open seats, scheduled games, and "What's new" notices ----
const vapid = () => webpush.setVapidDetails('mailto:duke@apotheosisconsulting.io', VAPID_PUBLIC.value(), VAPID_PRIVATE.value());
function whenText(ms, tz) {
  try { return new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz || 'America/Chicago', timeZoneName: 'short' }); }
  catch (e) { return new Date(ms).toUTCString(); }
}

// A new table: open seats tell the whole family group; a scheduled game invites the people picked.
exports.tableOpened = onDocumentCreated({ document: 'games/{id}', secrets: [VAPID_PUBLIC, VAPID_PRIVATE], region: 'us-central1', retry: false }, async ev => {
  const g = ev.data && ev.data.data(); if (!g || g.status !== 'lobby') return;
  const id = ev.params.id, host = g.hostName || 'Someone', table = g.name || 'a table';
  vapid();
  if (g.startAt) {
    const to = (g.invited || []).filter(u => u !== g.hostId);
    await Promise.all(to.map(u => pushTo(u, { title: `${host} scheduled a game`, body: `${table} · ${whenText(g.startAt, g.tz)}. Tap to say if you're in.`, url: '/#game-' + id, tag: 'sched-' + id })));
  } else if (g.open && g.size) {
    const grp = (await db.doc('groups/' + (g.group || 'POTTER13')).get()).data() || {};
    const to = (grp.members || []).filter(u => u !== g.hostId);
    const left = Math.max(1, g.size - 1);
    await Promise.all(to.map(u => pushTo(u, { title: `${host} opened a table`, body: `${table}: ${left} open seat${left === 1 ? '' : 's'}. First ones in get to play.`, url: '/#game-' + id, tag: 'open-' + id })));
  }
});

// Every 5 minutes: remind people about scheduled games 15 minutes before and when it's time.
exports.remindGames = onSchedule({ schedule: 'every 5 minutes', region: 'us-central1', secrets: [VAPID_PUBLIC, VAPID_PRIVATE] }, async () => {
  const now = Date.now();
  const snap = await db.collection('games').where('startAt', '>=', now - 30 * 60 * 1000).where('startAt', '<=', now + 20 * 60 * 1000).limit(100).get();
  if (snap.empty) return;
  vapid();
  for (const d of snap.docs) {
    const g = d.data(); if (g.status !== 'lobby') continue;
    const going = [...new Set([...(g.going || []), g.hostId])];
    const waiting = (g.invited || []).filter(u => !(g.going || []).includes(u) && !(g.notGoing || []).includes(u));
    const table = g.name || 'your table', url = '/#game-' + d.id;
    const left = g.startAt - now;
    if (!g.reminded15 && left <= 16 * 60 * 1000 && left > 2 * 60 * 1000) {
      await Promise.all([
        ...going.map(u => pushTo(u, { title: 'Game in 15 minutes', body: `${table} starts at ${whenText(g.startAt, g.tz)}.`, url, tag: 'rem-' + d.id })),
        ...waiting.map(u => pushTo(u, { title: 'Game in 15 minutes', body: `${table}. Are you in? Tap to answer.`, url, tag: 'rem-' + d.id }))]);
      await d.ref.update({ reminded15: true });
    } else if (!g.remindedNow && left <= 2 * 60 * 1000) {
      await Promise.all([...going, ...waiting].map(u => pushTo(u, { title: "It's game time", body: `${table} is starting. Tap to take your seat.`, url, tag: 'rem-' + d.id })));
      await d.ref.update({ remindedNow: true, reminded15: true });
    }
  }
});

// The owner posted a "What's new" notice: send it to everyone's phone.
exports.announce = onDocumentCreated({ document: 'announcements/{a}', secrets: [VAPID_PUBLIC, VAPID_PRIVATE], region: 'us-central1', retry: false, timeoutSeconds: 300 }, async ev => {
  const a = ev.data && ev.data.data(); if (!a) return;
  vapid();
  const members = await db.collection('members').get();
  const ids = members.docs.filter(m => (m.data().push || []).length || (m.data().fcm || []).length).map(m => m.id);
  for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map(u => pushTo(u, { title: a.title || 'New in Gin XIII', body: a.body || 'Tap to see what changed.', url: '/#news', tag: 'news-' + ev.params.a })));
  console.log('announce sent to', ids.length);
});
