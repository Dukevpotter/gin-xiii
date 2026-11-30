/* ===== Gen 13 rules engine (pure functions) ===== */
const SUITS = ['S', 'H', 'D', 'C'];
const SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣', J: '★' };
const RANK_LBL = ['JKR', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_PLURAL = ['Jokers', 'Aces', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', 'Jacks', 'Queens', 'Kings'];
const COUNT_WORD = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen'];

function parse(c) { const [r, s, d] = c.split('-'); return { r: +r, s, d: +d, id: c }; }
function makeDeck(n) {
  const out = [];
  for (let d = 0; d < n; d++) {
    for (const s of SUITS) for (let r = 1; r <= 13; r++) out.push(`${r}-${s}-${d}`);
    out.push(`0-J-${d * 2}`, `0-J-${d * 2 + 1}`);
  }
  return out;
}
function randInt(n) {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
  catch (e) { return Math.floor(Math.random() * n); }
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/* hand index 0..12 -> wild rank 1 (Ace) .. 13 (King) */
function wildRankFor(handNo) { return handNo + 1; }
function isWildP(p, wr) { return p.r === 0 || p.r === wr; }
function isWild(c, wr) { return isWildP(parse(c), wr); }
function cardPoints(c, wr) {
  const p = parse(c);
  if (isWildP(p, wr)) return 20;
  if (p.r === 1) return 1;
  if (p.r >= 11) return 10;
  return p.r;
}
function handPoints(cards, wr) { return cards.reduce((t, c) => t + cardPoints(c, wr), 0); }
function cardLabel(c) { const p = parse(c); return p.r === 0 ? 'Joker' : RANK_LBL[p.r] + SUIT_SYM[p.s]; }

/* A new book: 3+ cards, all naturals the same rank, any number of wilds.
   A book made only of the wild rank (plus jokers) counts as a book of that rank. */
const BOOK_MAX = 4; /* a book can never hold 5 cards */
function newSet(cards, wr) {
  if (cards.length < 3 || cards.length > BOOK_MAX) return null;
  const P = cards.map(parse);
  const nat = P.filter(p => !isWildP(p, wr));
  let rank;
  if (nat.length === 0) {
    if (!P.some(p => p.r !== 0)) return null; // all jokers: no rank
    rank = wr;
  } else {
    rank = nat[0].r;
    if (nat.some(p => p.r !== rank)) return null;
  }
  return { rank };
}
function fitsSet(cards, rank, wr) {
  return cards.length > 0 && cards.every(c => { const p = parse(c); return isWildP(p, wr) || p.r === rank; });
}
/* A run: 3+ cards, same suit, consecutive, Ace low only (A..K), wilds fill gaps/extend. */
function analyzeRun(cards, wr, suitForced) {
  if (cards.length < 3 || cards.length > 13) return null;
  const P = cards.map(parse);
  const nat = P.filter(p => !isWildP(p, wr));
  const w = P.length - nat.length;
  if (!nat.length) return null;
  const suit = suitForced || nat[0].s;
  if (nat.some(p => p.s !== suit)) return null;
  const rs = nat.map(p => p.r).sort((a, b) => a - b);
  for (let i = 1; i < rs.length; i++) if (rs[i] === rs[i - 1]) return null;
  const lo = rs[0], hi = rs[rs.length - 1];
  const gaps = (hi - lo + 1) - rs.length;
  if (gaps > w) return null;
  let extra = w - gaps, H = hi, L = lo;
  while (extra > 0 && H < 13) { H++; extra--; }
  while (extra > 0 && L > 1) { L--; extra--; }
  if (extra > 0) return null;
  return { suit, lo: L, hi: H };
}
/* Order a run's cards for display: naturals at their rank, wilds in the gaps. */
function orderRun(cards, wr, suit) {
  const a = analyzeRun(cards, wr, suit);
  if (!a) return cards.slice();
  const P = cards.map(parse);
  const byRank = {};
  const wilds = [];
  P.forEach(p => { if (isWildP(p, wr)) wilds.push(p.id); else byRank[p.r] = p.id; });
  const out = [];
  for (let r = a.lo; r <= a.hi; r++) out.push(byRank[r] || wilds.shift());
  return out.concat(wilds);
}
function sortHand(cards, wr, mode) {
  const key = c => {
    const p = parse(c);
    const w = isWildP(p, wr) ? 1 : 0;
    const si = p.r === 0 ? 4 : SUITS.indexOf(p.s);
    return mode === 'rank' ? [w, p.r, si] : [w, si, p.r];
  };
  return cards.slice().sort((a, b) => {
    const A = key(a), B = key(b);
    for (let i = 0; i < 3; i++) if (A[i] !== B[i]) return A[i] - B[i];
    return 0;
  });
}
function meldText(m) {
  if (m.type === 'set') {
    const n = m.cards.length;
    return `${COUNT_WORD[n] || n} ${RANK_PLURAL[m.rank]}`;
  }
  return `a ${SUIT_SYM[m.suit]} run ${RANK_LBL[m.lo]}–${RANK_LBL[m.hi]}`;
}
/* Points for the hand that just ended. Out player: X = -10, double bubble = -20. */
function scoreHand(players, hands, outUid, isDouble, wr) {
  const pts = {};
  players.forEach(u => { pts[u] = u === outUid ? (isDouble ? -20 : -10) : handPoints(hands[u] || [], wr); });
  return pts;
}
/* ===== end rules engine ===== */
/* ===== Runs with fixed wild positions ===== */
function runPlace(nat, wilds, L, H) {
  const byR = {};
  for (const p of nat) { if (p.r < L || p.r > H || byR[p.r]) return null; byR[p.r] = p.id; }
  const w = wilds.slice(), slots = [];
  for (let r = L; r <= H; r++) { if (byR[r]) slots.push(byR[r]); else { if (!w.length) return null; slots.push(w.shift()); } }
  return w.length ? null : slots;
}
/* Every way a set of cards can be laid as a run. Each option fixes what every wild stands for. */
function runOptions(cards, wr) {
  if (cards.length < 3 || cards.length > 13) return [];
  const P = cards.map(parse);
  const nat = P.filter(p => !isWildP(p, wr));
  const wilds = P.filter(p => isWildP(p, wr)).map(p => p.id);
  if (!nat.length) return [];
  const suit = nat[0].s;
  if (nat.some(p => p.s !== suit)) return [];
  const n = cards.length, out = [];
  for (let L = 1; L + n - 1 <= 13; L++) { const s = runPlace(nat, wilds, L, L + n - 1); if (s) out.push({ suit, lo: L, hi: L + n - 1, cards: s }); }
  return out;
}
/* Ways to add cards to the ends of an existing run. Cards already down never move. */
function extendOptions(m, cards, wr) {
  if (!cards.length) return [];
  const P = cards.map(parse);
  const nat = P.filter(p => !isWildP(p, wr));
  const wilds = P.filter(p => isWildP(p, wr)).map(p => p.id);
  if (nat.some(p => p.s !== m.suit)) return [];
  const k = cards.length, len = m.cards.length + k, out = [];
  for (let L = m.lo - k; L <= m.lo; L++) {
    const H = L + len - 1;
    if (L < 1 || H > 13 || H < m.hi) continue;
    const byR = {}; let ok = true;
    for (const p of nat) { if (!((p.r >= L && p.r < m.lo) || (p.r > m.hi && p.r <= H)) || byR[p.r]) { ok = false; break; } byR[p.r] = p.id; }
    if (!ok) continue;
    const w = wilds.slice(), low = [], high = [];
    for (let r = L; r < m.lo && ok; r++) { if (byR[r]) low.push(byR[r]); else if (w.length) low.push(w.shift()); else ok = false; }
    for (let r = m.hi + 1; r <= H && ok; r++) { if (byR[r]) high.push(byR[r]); else if (w.length) high.push(w.shift()); else ok = false; }
    if (!ok || w.length) continue;
    out.push({ lo: L, hi: H, cards: low.concat(m.cards, high) });
  }
  return out;
}
/* The slot a natural card can take back from a wild in a run, or -1. */
function swapSlot(m, card, wr) {
  const p = parse(card);
  if (m.type === 'set') {
    if (isWildP(p, wr) || p.r !== m.rank || m.rank === wr) return -1;
    return m.cards.findIndex(c => isWild(c, wr));
  }
  if (isWildP(p, wr) || p.s !== m.suit || p.r < m.lo || p.r > m.hi) return -1;
  const i = p.r - m.lo;
  return isWild(m.cards[i], wr) ? i : -1;
}
/* "wild is 3" style note for a run option */
function wildNote(opt, wr) {
  const roles = [];
  opt.cards.forEach((c, i) => { if (isWild(c, wr)) roles.push(RANK_LBL[opt.lo + i]); });
  return roles.length ? `wild = ${roles.join(', ')}` : '';
}

/* Cards can be added to a book only while it stays at 4 cards or fewer. */
function canAddToSet(m, cards, wr) { return fitsSet(cards, m.rank, wr) && m.cards.length + cards.length <= BOOK_MAX; }
/* ===== Engine: every move, for people and computer players ===== */
function ruleErr(msg) { const e = new Error(msg); e.user = true; return e; }
const Eng = {
  nm(n, u) { return (n.nicks && n.nicks[u]) || 'Player'; },
  log(n, t) { n.log = (n.log || []).concat(t).slice(-60); },
  isBot(n, u) { return !!(n.bots && n.bots[u]); },
  assertTurn(n, u) {
    if (n.status !== 'playing') throw ruleErr('This hand is over.');
    if (n.players[n.turn] !== u) throw ruleErr("It's not your turn.");
  },
  take(n, u, cards) {
    const h = n.hands[u];
    cards.forEach(c => { const i = h.indexOf(c); if (i < 0) throw ruleErr('That card is no longer in your hand.'); h.splice(i, 1); });
  },
  deal(n, handNo, dealer) {
    const N = n.players.length;
    const deck = shuffle(makeDeck(n.decks));
    const hands = {}; n.players.forEach(u => hands[u] = []);
    for (let k = 0; k < 7; k++) for (let i = 1; i <= N; i++) hands[n.players[(dealer + i) % N]].push(deck.pop());
    n.hands = hands; n.discard = [deck.pop()]; n.drawPile = deck;
    n.melds = []; n.laidDown = {}; n.turnsTaken = {}; n.lastDraw = null; n.lastHand = n.lastHand || null;
    n.pickups = {}; n.why = {};
    n.handNo = handNo; n.dealer = dealer; n.turn = (dealer + 1) % N; n.phase = 'draw'; n.status = 'playing';
    Eng.log(n, `Hand ${handNo + 1}: ${RANK_PLURAL[wildRankFor(handNo)]} and Jokers are wild. ${Eng.nm(n, n.players[dealer])} dealt.`);
  },
  endHand(n, u) {
    const wr = wildRankFor(n.handNo);
    const dbl = (n.turnsTaken[u] || 0) === 1;
    const pts = scoreHand(n.players, n.hands, u, dbl, wr);
    n.players.forEach(p => { n.scores[p] = (n.scores[p] || []).concat(pts[p]); });
    n.lastHand = { handNo: n.handNo, outBy: u, double: dbl, points: pts, hands: JSON.parse(JSON.stringify(n.hands)) };
    Eng.log(n, `${Eng.nm(n, u)} went out${dbl ? ' on the first turn. Double bubble!' : '.'}`);
    n.status = n.handNo >= 12 ? 'finished' : 'handover'; n.phase = 'done';
  },
  draw(n, u, src) {
    Eng.assertTurn(n, u);
    if (n.phase !== 'draw') throw ruleErr('You already drew this turn.');
    let c;
    if (src === 'discard') {
      if (!n.discard.length) throw ruleErr('The discard pile is empty.');
      c = n.discard.pop();
      n.pickups = n.pickups || {}; (n.pickups[u] = n.pickups[u] || []).push(c);
      Eng.log(n, `${Eng.nm(n, u)} picked up ${cardLabel(c)}.`);
    } else {
      if (!n.drawPile.length) {
        const top = n.discard.pop(); n.drawPile = shuffle(n.discard); n.discard = top ? [top] : [];
        if (n.drawPile.length) Eng.log(n, 'Deck ran out. Discards shuffled back in.');
      }
      if (!n.drawPile.length) throw ruleErr('No cards left in the deck. Take the discard.');
      c = n.drawPile.pop();
      Eng.log(n, `${Eng.nm(n, u)} drew from the deck.`);
    }
    n.hands[u].push(c);
    n.turnsTaken[u] = (n.turnsTaken[u] || 0) + 1;
    n.phase = 'play'; n.lastDraw = { uid: u, card: c };
    return c;
  },
  lay(n, u, cards, type, lo) {
    Eng.assertTurn(n, u);
    if (n.phase !== 'play') throw ruleErr('Draw or pick up first.');
    const wr = wildRankFor(n.handNo);
    let meld;
    if (type === 'set') {
      const a = newSet(cards, wr); if (!a) throw ruleErr('A book is 3 or 4 of the same card (wilds count).');
      meld = { type: 'set', rank: a.rank, cards: cards.slice() };
    } else {
      const opts = runOptions(cards, wr);
      const a = opts.find(o => o.lo === lo) || (opts.length === 1 ? opts[0] : null) || (lo == null && opts[0]) || null;
      if (!a) throw ruleErr('A run needs 3 or more in a row, same suit. Aces are low only.');
      meld = { type: 'run', suit: a.suit, lo: a.lo, hi: a.hi, cards: a.cards };
    }
    Eng.take(n, u, cards);
    meld.id = 'm' + Date.now().toString(36) + n.melds.length + randInt(1000); meld.owner = u;
    n.melds.push(meld); n.laidDown[u] = true;
    Eng.log(n, `${Eng.nm(n, u)} laid down ${meldText(meld)}.`);
    if (!n.hands[u].length) Eng.endHand(n, u);
    return meld;
  },
  add(n, u, meldId, cards, lo) {
    Eng.assertTurn(n, u);
    if (n.phase !== 'play') throw ruleErr('Draw or pick up first.');
    if (!n.laidDown[u]) throw ruleErr("Lay down a book of your own before playing on someone else's.");
    const wr = wildRankFor(n.handNo);
    const m = n.melds.find(x => x.id === meldId); if (!m) throw ruleErr('That book is gone.');
    if (!cards.length) throw ruleErr('Pick the cards to add first.');
    if (m.type === 'set') {
      if (!fitsSet(cards, m.rank, wr)) throw ruleErr(`Only ${RANK_PLURAL[m.rank]} or wild cards fit that book.`);
      if (m.cards.length + cards.length > BOOK_MAX) throw ruleErr('A book can never have more than 4 cards. Play your card and take the wild instead.');
      m.cards = m.cards.concat(cards);
    } else {
      const opts = extendOptions(m, cards, wr);
      const a = opts.find(o => o.lo === lo) || (opts.length === 1 ? opts[0] : null) || (lo == null && opts[0]) || null;
      if (!a) throw ruleErr("Those cards don't extend that run.");
      m.cards = a.cards; m.lo = a.lo; m.hi = a.hi;
    }
    Eng.take(n, u, cards);
    const whose = m.owner === u ? 'their own' : `${Eng.nm(n, m.owner)}'s`;
    Eng.log(n, `${Eng.nm(n, u)} played ${cards.map(cardLabel).join(' ')} on ${whose} ${m.type === 'set' ? RANK_PLURAL[m.rank] : 'run'}.`);
    if (!n.hands[u].length) Eng.endHand(n, u);
    return m;
  },
  swap(n, u, meldId, card) {
    Eng.assertTurn(n, u);
    if (n.phase !== 'play') throw ruleErr('Draw or pick up first.');
    if (!n.laidDown[u]) throw ruleErr("Lay down a book of your own before playing on someone else's.");
    const wr = wildRankFor(n.handNo);
    const m = n.melds.find(x => x.id === meldId); if (!m) throw ruleErr('That book is gone.');
    const i = swapSlot(m, card, wr);
    if (i < 0) throw ruleErr("That card can't take a wild from there.");
    const w = m.cards[i];
    Eng.take(n, u, [card]);
    m.cards[i] = card;
    n.hands[u].push(w);
    n.lastDraw = { uid: u, card: w };
    const whose = m.owner === u ? 'their own' : `${Eng.nm(n, m.owner)}'s`;
    Eng.log(n, `${Eng.nm(n, u)} played ${cardLabel(card)} on ${whose} ${m.type === 'set' ? RANK_PLURAL[m.rank] : 'run'} and picked up the ${cardLabel(w)}.`);
    return w;
  },
  discard(n, u, card) {
    Eng.assertTurn(n, u);
    if (n.phase !== 'play') throw ruleErr('Draw or pick up first.');
    Eng.take(n, u, [card]);
    n.discard.push(card);
    Eng.log(n, `${Eng.nm(n, u)} discarded ${cardLabel(card)}.`);
    if (!n.hands[u].length) { Eng.endHand(n, u); return; }
    n.turn = (n.turn + 1) % n.players.length; n.phase = 'draw'; n.lastDraw = null;
  },
  nextHand(n) {
    if (n.status !== 'handover') throw ruleErr('This hand is still going.');
    Eng.deal(n, n.handNo + 1, (n.dealer + 1) % n.players.length);
  }
};
