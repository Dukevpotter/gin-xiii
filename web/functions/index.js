// Push notifications for Gin XIII (Android app and web browsers, via Web Push).
//  - Table invites: "Duke started a table and asked you to join"
//  - Your turn / your deal, when the game moves to you
// Each phone's push subscription is saved on that person's private account record (members/{uid}.push).
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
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
