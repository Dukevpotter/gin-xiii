// Push notifications for Gin XIII (Android app and web browsers, via Web Push).
//  - Table invites: "Duke started a table and asked you to join"
//  - Your turn / your deal, when the game moves to you
// Each phone's push subscription is saved on that person's private account record (members/{uid}.push).
const { onDocumentUpdated, onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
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
