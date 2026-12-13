// Firestore rules check: tables are only visible to the people at them.
// Run: npx firebase emulators:exec --only firestore --project demo-gin "node tests/rules.test.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs, arrayUnion } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-gin', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  for (const u of ['A', 'B', 'C']) await setDoc(doc(db, 'members/' + u), { code: 'X' });
  await setDoc(doc(db, 'games/lobby1'), { id: 'lobby1', hostId: 'A', members: ['A'], status: 'lobby', created: 1, rev: 0 });
  await setDoc(doc(db, 'games/lobby1/seats/A'), { uid: 'A' });
  await setDoc(doc(db, 'games/play1'), { id: 'play1', hostId: 'A', members: ['A', 'B'], players: ['A', 'B', 'bot-0'], status: 'playing', created: 2, rev: 3 });
  await setDoc(doc(db, 'games/play1/seats/A'), { uid: 'A' });
  await setDoc(doc(db, 'games/play1/reactions/r1'), { uid: 'A', text: 'Ha!', at: 1 });
  await setDoc(doc(db, 'games/old1'), { id: 'old1', hostId: 'B', players: ['B', 'C'], status: 'finished', created: 3, rev: 9 });
});
const as = u => env.authenticatedContext(u).firestore();
const A = as('A'), B = as('B'), C = as('C'), X = as('nobody');
let n = 0, bad = 0;
async function t(name, p){ n++; try { await p; console.log('ok  ', name); } catch(e){ bad++; console.log('FAIL', name, '-', e.message.split('\n')[0]); } }

await t('host reads own playing table', assertSucceeds(getDoc(doc(A, 'games/play1'))));
await t('player reads playing table', assertSucceeds(getDoc(doc(B, 'games/play1'))));
await t('outsider cannot read playing table', assertFails(getDoc(doc(C, 'games/play1'))));
await t('outsider cannot read its seats', assertFails(getDocs(collection(C, 'games/play1/seats'))));
await t('outsider cannot read its reactions', assertFails(getDocs(collection(C, 'games/play1/reactions'))));
await t('player reads reactions', assertSucceeds(getDocs(collection(B, 'games/play1/reactions'))));
await t('player of old game (no members field) reads it', assertSucceeds(getDoc(doc(C, 'games/old1'))));
await t('non-family cannot read', assertFails(getDoc(doc(X, 'games/lobby1'))));
await t('family can open a lobby from an invite', assertSucceeds(getDoc(doc(C, 'games/lobby1'))));
await t('family can see lobby seats', assertSucceeds(getDocs(collection(C, 'games/lobby1/seats'))));
await t('list: my tables by players', assertSucceeds(getDocs(query(collection(C, 'games'), where('players', 'array-contains', 'C')))));
await t('list: my tables by members', assertSucceeds(getDocs(query(collection(B, 'games'), where('members', 'array-contains', 'B')))));
await t('list: my tables by host', assertSucceeds(getDocs(query(collection(A, 'games'), where('hostId', '==', 'A')))));
await t('list: everyone\'s tables is refused', assertFails(getDocs(collection(C, 'games'))));
await t('list: someone else\'s tables is refused', assertFails(getDocs(query(collection(C, 'games'), where('players', 'array-contains', 'A')))));
await t('joiner adds self to lobby members', assertSucceeds(updateDoc(doc(C, 'games/lobby1'), { members: arrayUnion('C') })));
await t('joiner cannot add someone else', assertFails(updateDoc(doc(B, 'games/lobby1'), { members: arrayUnion('Z') })));
await t('joiner cannot change other fields', assertFails(updateDoc(doc(B, 'games/lobby1'), { name: 'mine', members: arrayUnion('B') })));
await t('outsider cannot join a game in progress', assertFails(updateDoc(doc(C, 'games/play1'), { members: arrayUnion('C') })));
await t('joined member now reads lobby', assertSucceeds(getDoc(doc(C, 'games/lobby1'))));
await t('host can create a table', assertSucceeds(setDoc(doc(B, 'games/new1'), { id: 'new1', hostId: 'B', members: ['B'], status: 'lobby', created: 5, rev: 0 })));

await env.cleanup();
console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
