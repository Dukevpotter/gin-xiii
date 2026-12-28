// Firestore rules check: family groups, and tables visible only to the people at them.
// Run: npx firebase emulators:exec --only firestore --project demo-gin "node tests/rules.test.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, addDoc, arrayUnion, arrayRemove, deleteField } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-gin', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  await setDoc(doc(db, 'groups/POTTER13'), { code: 'POTTER13', name: 'Potter family', ownerId: 'A', members: ['A', 'B', 'C'], names: { A: 'Duke', B: 'Jackie', C: 'Kid' }, created: 1 });
  await setDoc(doc(db, 'groups/FULLHOUSE'), { code: 'FULLHOUSE', name: 'Full', ownerId: 'F0', members: Array.from({ length: 12 }, (_, i) => 'F' + i), names: {}, created: 1 });
  await setDoc(doc(db, 'games/lobby1'), { id: 'lobby1', group: 'POTTER13', hostId: 'A', members: ['A'], status: 'lobby', created: 1, rev: 0 });
  await setDoc(doc(db, 'games/lobby1/seats/A'), { uid: 'A' });
  await setDoc(doc(db, 'games/play1'), { id: 'play1', group: 'POTTER13', hostId: 'A', members: ['A', 'B'], players: ['A', 'B', 'bot-0'], status: 'playing', created: 2, rev: 3 });
  await setDoc(doc(db, 'games/play1/seats/A'), { uid: 'A' });
  await setDoc(doc(db, 'games/play1/reactions/r1'), { uid: 'A', text: 'Ha!', at: 1 });
  await setDoc(doc(db, 'games/play1/chat/m1'), { uid: 'A', text: 'hi', at: 1 });
  await setDoc(doc(db, 'games/open1'), { id: 'open1', group: 'POTTER13', hostId: 'A', members: ['A', 'B'], status: 'lobby', open: true, size: 2, created: 3, rev: 0 });
  await setDoc(doc(db, 'games/open1/seats/A'), { uid: 'A' });
  await setDoc(doc(db, 'games/open1/seats/B'), { uid: 'B' });
  await setDoc(doc(db, 'games/sched1'), { id: 'sched1', group: 'POTTER13', hostId: 'A', members: ['A'], invited: ['B', 'C'], going: ['A'], notGoing: [], status: 'lobby', startAt: 9e12, size: 3, created: 4, rev: 0 });
  await setDoc(doc(db, 'announcements/old'), { title: 't', body: 'b', at: 1, by: 'A' });
  await setDoc(doc(db, 'games/old1'), { id: 'old1', hostId: 'B', players: ['B', 'C'], status: 'finished', created: 3, rev: 9 });
  await setDoc(doc(db, 'profiles/A'), { name: 'Duke', rating: 1000 });
});
const as = u => env.authenticatedContext(u).firestore();
const A = as('A'), B = as('B'), C = as('C'), S = as('S'), T = as('T');
const anon = env.unauthenticatedContext().firestore();
let n = 0, bad = 0;
async function t(name, p){ n++; try { await p; console.log('ok  ', name); } catch(e){ bad++; console.log('FAIL', name, '-', e.message.split('\n')[0]); } }

// --- groups ---
await t('stranger can look up a group by its code', assertSucceeds(getDoc(doc(S, 'groups/POTTER13'))));
await t('signed-out cannot look up a group', assertFails(getDoc(doc(anon, 'groups/POTTER13'))));
await t('list: my groups', assertSucceeds(getDocs(query(collection(B, 'groups'), where('members', 'array-contains', 'B')))));
await t('list: all groups is refused', assertFails(getDocs(collection(S, 'groups'))));
await t('create a group with my own code', assertSucceeds(setDoc(doc(S, 'groups/SMITHS22'), { code: 'SMITHS22', name: 'Smiths', ownerId: 'S', members: ['S'], names: { S: 'Sam' }, created: 5 })));
await t('cannot create a group with a short code', assertFails(setDoc(doc(S, 'groups/ABC'), { code: 'ABC', name: 'x', ownerId: 'S', members: ['S'], names: { S: 'Sam' }, created: 5 })));
await t('cannot create a group that adds other people', assertFails(setDoc(doc(S, 'groups/SMITHS33'), { code: 'SMITHS33', name: 'x', ownerId: 'S', members: ['S', 'T'], names: { S: 'Sam' }, created: 5 })));
await t('cannot take over an existing code', assertFails(setDoc(doc(S, 'groups/POTTER13'), { code: 'POTTER13', name: 'mine', ownerId: 'S', members: ['S'], names: { S: 'Sam' }, created: 5 })));
await t('join a group with the code', assertSucceeds(updateDoc(doc(T, 'groups/SMITHS22'), { members: arrayUnion('T'), 'names.T': 'Tia' })));
await t('cannot join a full group (12)', assertFails(updateDoc(doc(T, 'groups/FULLHOUSE'), { members: arrayUnion('T'), 'names.T': 'Tia' })));
await t('cannot add someone else', assertFails(updateDoc(doc(T, 'groups/POTTER13'), { members: arrayUnion('Z'), 'names.Z': 'Z' })));
await t('cannot rename a group you don\'t own', assertFails(updateDoc(doc(B, 'groups/POTTER13'), { name: 'Jackie rules' })));
await t('member can leave', assertSucceeds(updateDoc(doc(T, 'groups/SMITHS22'), { members: arrayRemove('T'), 'names.T': deleteField() })));
await t('member cannot remove someone else', assertFails(updateDoc(doc(C, 'groups/POTTER13'), { members: arrayRemove('B') })));
await t('owner can remove someone', assertSucceeds(updateDoc(doc(A, 'groups/POTTER13'), { members: arrayRemove('C'), 'names.C': deleteField() })));
await t('owner cannot add someone', assertFails(updateDoc(doc(A, 'groups/POTTER13'), { members: arrayUnion('Z') })));
await t('C rejoins with the code', assertSucceeds(updateDoc(doc(C, 'groups/POTTER13'), { members: arrayUnion('C'), 'names.C': 'Kid' })));
await t('owner hands group to B and leaves', assertSucceeds(updateDoc(doc(S, 'groups/SMITHS22'), { ownerId: 'S' })));
await t('owner can delete own group', assertSucceeds(deleteDoc(doc(S, 'groups/SMITHS22'))));

// --- tables ---
await t('host reads own playing table', assertSucceeds(getDoc(doc(A, 'games/play1'))));
await t('player reads playing table', assertSucceeds(getDoc(doc(B, 'games/play1'))));
await t('group member not at table cannot read a game in progress', assertFails(getDoc(doc(C, 'games/play1'))));
await t('outsider cannot read its seats', assertFails(getDocs(collection(C, 'games/play1/seats'))));
await t('outsider cannot read its reactions', assertFails(getDocs(collection(C, 'games/play1/reactions'))));
await t('player reads reactions', assertSucceeds(getDocs(collection(B, 'games/play1/reactions'))));
await t('player reads table chat', assertSucceeds(getDocs(collection(B, 'games/play1/chat'))));
await t('outsider cannot read table chat', assertFails(getDocs(collection(C, 'games/play1/chat'))));
await t('player sends a chat message', assertSucceeds(addDoc(collection(B, 'games/play1/chat'), { uid: 'B', text: 'nice', at: 5 })));
await t('cannot send chat as someone else', assertFails(addDoc(collection(B, 'games/play1/chat'), { uid: 'A', text: 'x', at: 5 })));
await t('outsider cannot send chat', assertFails(addDoc(collection(C, 'games/play1/chat'), { uid: 'C', text: 'x', at: 5 })));
await t('chat message too long', assertFails(addDoc(collection(B, 'games/play1/chat'), { uid: 'B', text: 'x'.repeat(281), at: 5 })));
await t('chat message no extra fields', assertFails(addDoc(collection(B, 'games/play1/chat'), { uid: 'B', text: 'x', at: 5, name: 'y' })));
await t('@mention someone at the table', assertSucceeds(addDoc(collection(B, 'games/play1/chat'), { uid: 'B', text: '@Duke hi', at: 6, to: ['A'] })));
await t('cannot @mention someone not at the table', assertFails(addDoc(collection(B, 'games/play1/chat'), { uid: 'B', text: '@C hi', at: 6, to: ['C'] })));
await t('cannot delete someone else\'s message', assertFails(deleteDoc(doc(B, 'games/play1/chat/m1'))));
await t('can delete own message', assertSucceeds(deleteDoc(doc(A, 'games/play1/chat/m1'))));
await t('anyone signed in files a report', assertSucceeds(addDoc(collection(B, 'reports'), { by: 'B', about: 'A', gameId: 'play1', msgId: 'm1', text: 'hi', at: 5 })));
await t('cannot file a report as someone else', assertFails(addDoc(collection(B, 'reports'), { by: 'A', about: 'C', gameId: 'play1', msgId: 'm1', text: 'hi', at: 5 })));
await t('players cannot read reports', assertFails(getDocs(collection(B, 'reports'))));
await t('block list saved on own member record', assertSucceeds(setDoc(doc(B, 'members/B'), { blocked: ['A'] }, { merge: true })));
await t('player of an old game reads it', assertSucceeds(getDoc(doc(C, 'games/old1'))));
await t('group member opens a lobby from an invite', assertSucceeds(getDoc(doc(C, 'games/lobby1'))));
await t('group member sees lobby seats', assertSucceeds(getDocs(collection(C, 'games/lobby1/seats'))));
await t('someone outside the group cannot open the lobby', assertFails(getDoc(doc(S, 'games/lobby1'))));
await t('someone outside the group cannot take a seat', assertFails(setDoc(doc(S, 'games/lobby1/seats/S'), { uid: 'S' })));
await t('group member takes a seat', assertSucceeds(setDoc(doc(C, 'games/lobby1/seats/C'), { uid: 'C' })));
await t('group member adds self to lobby', assertSucceeds(updateDoc(doc(C, 'games/lobby1'), { members: arrayUnion('C') })));
await t('cannot add someone else to a lobby', assertFails(updateDoc(doc(B, 'games/lobby1'), { members: arrayUnion('Z') })));
await t('cannot change other lobby fields', assertFails(updateDoc(doc(B, 'games/lobby1'), { name: 'mine', members: arrayUnion('B') })));
await t('list: open tables in my family group', assertSucceeds(getDocs(query(collection(B, 'games'), where('group', '==', 'POTTER13'), where('status', '==', 'lobby'), where('open', '==', true)))));
await t('list: cannot list another family\'s open tables', assertFails(getDocs(query(collection(S, 'games'), where('group', '==', 'POTTER13'), where('status', '==', 'lobby'), where('open', '==', true)))));
await t('seated player starts a full open table', assertSucceeds(updateDoc(doc(B, 'games/open1'), { status: 'playing', players: ['A', 'B'], rev: 1 })));
await t('invited says I\'m in', assertSucceeds(updateDoc(doc(B, 'games/sched1'), { going: arrayUnion('B') })));
await t('cannot answer for someone else', assertFails(updateDoc(doc(B, 'games/sched1'), { going: arrayUnion('C') })));
await t('switch to can\'t make it', assertSucceeds(updateDoc(doc(B, 'games/sched1'), { going: arrayRemove('B'), notGoing: arrayUnion('B') })));
await t('cannot remove someone else\'s answer', assertFails(updateDoc(doc(B, 'games/sched1'), { going: arrayRemove('A') })));
await t('non-host cannot start a scheduled table that is not full', assertFails(updateDoc(doc(B, 'games/sched1'), { status: 'playing', players: ['A', 'B'] })));
await t('anyone signed in reads update notices', assertSucceeds(getDoc(doc(B, 'announcements/old'))));
await t('regular player cannot post an update notice', assertFails(setDoc(doc(B, 'announcements/new1'), { title: 't', body: 'b', at: 1, by: 'B' })));
await t('list: my tables by players', assertSucceeds(getDocs(query(collection(C, 'games'), where('players', 'array-contains', 'C')))));
await t('list: my tables by members', assertSucceeds(getDocs(query(collection(B, 'games'), where('members', 'array-contains', 'B')))));
await t('list: my tables by host', assertSucceeds(getDocs(query(collection(A, 'games'), where('hostId', '==', 'A')))));
await t('list: everyone\'s tables is refused', assertFails(getDocs(collection(C, 'games'))));
await t('create a table in my group', assertSucceeds(setDoc(doc(B, 'games/new1'), { id: 'new1', group: 'POTTER13', hostId: 'B', members: ['B'], status: 'lobby', created: 5, rev: 0 })));
await t('cannot create a table in a group I\'m not in', assertFails(setDoc(doc(S, 'games/new2'), { id: 'new2', group: 'POTTER13', hostId: 'S', members: ['S'], status: 'lobby', created: 5, rev: 0 })));
await t('outsider cannot create a group-less table', assertFails(setDoc(doc(S, 'games/new3'), { id: 'new3', hostId: 'S', members: ['S'], status: 'lobby', created: 5, rev: 0 })));
await t('older app: Potter member creates a table with no group', assertSucceeds(setDoc(doc(B, 'games/new4'), { id: 'new4', hostId: 'B', members: ['B'], status: 'lobby', created: 5, rev: 0 })));
await t('older app: Potter member opens a group-less lobby', assertSucceeds(getDoc(doc(C, 'games/new4'))));
await t('older app: outsider cannot open a group-less lobby', assertFails(getDoc(doc(S, 'games/new4'))));

// --- in-app invites ---
await t('host invites a group member', assertSucceeds(updateDoc(doc(A, 'games/lobby1'), { invited: arrayUnion('B') })));
await t('someone at the table invites another member', assertSucceeds(updateDoc(doc(C, 'games/lobby1'), { invited: arrayUnion('A') })));
await t('someone not at the table cannot invite', assertFails(updateDoc(doc(B, 'games/lobby1'), { invited: arrayUnion('S') })));
await t('cannot un-invite others or change other fields while inviting', assertFails(updateDoc(doc(C, 'games/lobby1'), { invited: arrayUnion('S'), name: 'x' })));
await t('invited person lists their invites', assertSucceeds(getDocs(query(collection(B, 'games'), where('invited', 'array-contains', 'B')))));
await t('invited person opens the table', assertSucceeds(getDoc(doc(B, 'games/lobby1'))));
await t('list: someone else\'s invites is refused', assertFails(getDocs(query(collection(S, 'games'), where('invited', 'array-contains', 'B')))));

// --- accounts and profiles ---
await t('anyone signed in can make their own account record', assertSucceeds(setDoc(doc(S, 'members/S'), { name: 'Sam', joined: 1, age13: true })));
await t('cannot read someone else\'s account record', assertFails(getDoc(doc(S, 'members/A'))));
await t('read a profile by id', assertSucceeds(getDoc(doc(S, 'profiles/A'))));
await t('cannot list all profiles', assertFails(getDocs(collection(S, 'profiles'))));
await t('write own profile', assertSucceeds(setDoc(doc(S, 'profiles/S'), { name: 'Sam', rating: 1000 })));
await t('cannot write someone else\'s profile', assertFails(setDoc(doc(S, 'profiles/A'), { name: 'x' })));

await env.cleanup();
console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
