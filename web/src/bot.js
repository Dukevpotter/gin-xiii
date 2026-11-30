/* ===== Computer players and coach ===== */
const LEVELS = { easy: 1, medium: 2, hard: 3 };
const LEVEL_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const BOT_NAMES = ['Rusty', 'Dottie', 'Hank', 'Mabel', 'Otis', 'Pearl', 'Earl', 'June', 'Buck', 'Opal', 'Clyde'];

const BOT_CFG = { dangerW: 1.5, hardWildPile: 6, hardMargin: 4 };
const Bot = (() => {
  const P = c => parse(c);
  const ptsP = (p, wr) => isWildP(p, wr) ? 20 : p.r === 1 ? 1 : p.r >= 11 ? 10 : p.r;
  const rnd = () => { try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; } catch (e) { return Math.random(); } };
  const list = cards => cards.map(cardLabel).join(' ');

  /* Best way to arrange a hand into books and runs: fewest points left over. */
  function analyze(cards, wr) {
    const wildIds = cards.filter(c => isWild(c, wr));
    const nats = cards.filter(c => !isWild(c, wr)).map(P)
      .sort((a, b) => a.r - b.r || a.s.localeCompare(b.s) || a.id.localeCompare(b.id));
    const memo = new Map();
    function better(a, b) { return !b || a.dead < b.dead || (a.dead === b.dead && a.w > b.w); }
    function solve(rest, w) {
      if (!rest.length) return { dead: 0, w, melds: [] };
      const key = rest.map(p => p.id).join(',') + '|' + w;
      if (memo.has(key)) return memo.get(key);
      const [c, ...others] = rest;
      let r = solve(others, w);
      let best = { dead: r.dead + ptsP(c, wr), w: r.w, melds: r.melds };
      // books containing c
      const same = others.filter(p => p.r === c.r);
      const subsets = [[]];
      same.slice(0, 4).forEach(p => { const n = subsets.length; for (let i = 0; i < n; i++) if (subsets[i].length < 3) subsets.push(subsets[i].concat(p)); });
      for (const S of subsets) {
        const k = 1 + S.length;
        for (let wu = Math.max(0, 3 - k); wu <= Math.min(w, BOOK_MAX - k); wu++) {
          const ids = new Set(S.map(p => p.id));
          r = solve(others.filter(p => !ids.has(p.id)), w - wu);
          const cand = { dead: r.dead, w: r.w, melds: [{ type: 'set', rank: c.r, nat: [c.id, ...S.map(p => p.id)], w: wu }, ...r.melds] };
          if (better(cand, best)) best = cand;
        }
      }
      // runs whose lowest natural is c
      const bySuit = {};
      others.forEach(p => { if (p.s === c.s && p.r > c.r && !bySuit[p.r]) bySuit[p.r] = p; });
      for (let H = c.r; H <= 13; H++) {
        for (let L = Math.max(1, c.r - w); L <= c.r; L++) {
          const len = H - L + 1; if (len < 3) continue;
          const used = [c]; for (let x = c.r + 1; x <= H; x++) if (bySuit[x]) used.push(bySuit[x]);
          const need = len - used.length; if (need > w) continue;
          const ids = new Set(used.map(p => p.id));
          r = solve(others.filter(p => !ids.has(p.id)), w - need);
          const cand = { dead: r.dead, w: r.w, melds: [{ type: 'run', suit: c.s, L, H, nat: used.map(p => p.id), w: need }, ...r.melds] };
          if (better(cand, best)) best = cand;
        }
      }
      memo.set(key, best);
      return best;
    }
    const s = solve(nats, wildIds.length);
    const pool = wildIds.slice();
    const melds = s.melds.map(m => {
      const ws = pool.splice(0, m.w);
      if (m.type === 'set') return { type: 'set', rank: m.rank, cards: m.nat.concat(ws) };
      const all = m.nat.concat(ws);
      const opt = runOptions(all, wr).find(o => o.lo === m.L) || runOptions(all, wr)[0];
      return { type: 'run', suit: m.suit, lo: opt.lo, cards: all };
    });
    const used = new Set(melds.flatMap(m => m.cards));
    const deadCards = cards.filter(c => !used.has(c) && !isWild(c, wr));
    return { dead: s.dead, melds, leftWilds: pool, deadCards };
  }

  /* How good a hand is going forward (lower is better). */
  function potential(cards, wr, level, gone) {
    const a = analyze(cards, wr);
    let v = a.dead + a.leftWilds.length * 3;
    if (level >= 2) {
      const dead = a.deadCards.map(P);
      const live = (r, s) => !gone || [...gone.keys()].length === 0 || !gone.has(s ? r + s : 'r' + r);
      dead.forEach(p => {
        const pair = dead.find(q => q !== p && q.r === p.r);
        const near = dead.find(q => q !== p && q.s === p.s && Math.abs(q.r - p.r) <= 2 && q.r !== p.r);
        if (pair && (!gone || (gone.get('r' + p.r) || 0) < 2)) v -= 0.5 * ptsP(p, wr);
        else if (near) {
          const lo = Math.min(p.r, near.r), hi = Math.max(p.r, near.r);
          const needs = hi - lo === 2 ? [lo + 1] : [lo - 1, hi + 1].filter(r => r >= 1 && r <= 13);
          if (!gone || needs.some(r => !gone.has(r + p.s))) v -= 0.35 * ptsP(p, wr);
        }
      });
    }
    return v;
  }
  /* Cards nobody can draw any more: in the discard pile (below the top) or on the table. */
  function goneMap(n) {
    const m = new Map();
    const seen = n.discard.slice(0, -1).concat(n.melds.flatMap(x => x.cards));
    seen.forEach(c => { const p = P(c); if (p.r === 0) return; m.set(p.r + p.s, 1); m.set('r' + p.r, (m.get('r' + p.r) || 0) + 1); });
    return m;
  }
  function unseen(n, u) {
    const known = new Set(n.hands[u].concat(n.discard, n.melds.flatMap(x => x.cards)));
    return makeDeck(n.decks).filter(c => !known.has(c));
  }
  function bestAfterDraw(hand, card, wr, level, gone) {
    const full = hand.concat(card);
    let best = Infinity;
    full.forEach((x, i) => { if (isWild(x, wr) && full.some(y => !isWild(y, wr))) return; const rest = full.slice(0, i).concat(full.slice(i + 1)); best = Math.min(best, potential(rest, wr, level, gone)); });
    return best;
  }

  function meldWith(a, card) { return a.melds.find(m => m.cards.includes(card)); }

  /* Should this player take the top discard? */
  function drawDecision(n, u, level) {
    const wr = wildRankFor(n.handNo);
    const d = n.discard[n.discard.length - 1];
    const hand = n.hands[u];
    if (!d) return { take: false, why: 'Drew from the deck. The discard pile was empty.' };
    if (isWild(d, wr)) {
      const take = level >= 2 || rnd() < 0.6;
      return { take, why: take ? `Took the ${cardLabel(d)} from the discard. Wild cards are always worth grabbing.` : `Drew from the deck.` };
    }
    const after = analyze(hand.concat(d), wr);
    const m = meldWith(after, d);
    if (level === 1) {
      return m ? { take: true, why: `Took the ${cardLabel(d)} from the discard because it makes ${list(m.cards)}.` }
               : { take: false, why: `Drew from the deck. The ${cardLabel(d)} didn't make anything.` };
    }
    if (level === 3) {
      const gone = goneMap(n);
      const takeVal = bestAfterDraw(hand, d, wr, 3, gone);
      const pool = unseen(n, u);
      const sample = pool.length > 24 ? pool.sort(() => rnd() - 0.5).slice(0, 24) : pool;
      const deckVal = sample.reduce((t, c) => t + bestAfterDraw(hand, c, wr, 3, gone), 0) / Math.max(1, sample.length);
      if (takeVal < deckVal - BOT_CFG.hardMargin * 0.25) {
        return { take: true, why: m ? `Took the ${cardLabel(d)} from the discard because it makes ${list(m.cards)}.` : `Took the ${cardLabel(d)} from the discard. It fits better than a blind draw would.` };
      }
      return { take: false, why: `Drew from the deck. On average a blind draw was better than the ${cardLabel(d)}.` };
    }
    const now = potential(hand, wr, level);
    const full = hand.concat(d);
    let bestAfter = Infinity;
    full.forEach((x, i) => { if (x === d || isWild(x, wr)) return; const rest = full.slice(0, i).concat(full.slice(i + 1)); bestAfter = Math.min(bestAfter, potential(rest, wr, level)); });
    const margin = m ? 0 : (level === 3 ? BOT_CFG.hardMargin : 3);
    if (bestAfter < now - margin) {
      return { take: true, why: m ? `Took the ${cardLabel(d)} from the discard because it makes ${list(m.cards)}.` : `Took the ${cardLabel(d)} from the discard. It fits with cards already in hand.` };
    }
    return { take: false, why: `Drew from the deck. The ${cardLabel(d)} didn't help enough.` };
  }

  /* What does discarding this card give away to the next player? Uses only what everyone can see. */
  function danger(n, u, card) {
    const wr = wildRankFor(n.handNo);
    const N = n.players.length, i = n.players.indexOf(u);
    const next = n.players[(i + 1) % N];
    const p = P(card), reasons = [];
    let d = 0;
    if (isWild(card, wr)) return { d: 30, reasons: ['it is wild'], next };
    for (const pc of (n.pickups && n.pickups[next]) || []) {
      const q = P(pc);
      if (q.r === p.r && !isWildP(q, wr)) { d += 6; reasons.push(`${Eng.nm(n, next)} picked up a ${RANK_LBL[q.r]} earlier`); break; }
      if (q.s === p.s && Math.abs(q.r - p.r) <= 2 && !isWildP(q, wr)) { d += 4; reasons.push(`${Eng.nm(n, next)} picked up the ${cardLabel(pc)} earlier`); break; }
    }
    if (n.laidDown && n.laidDown[next]) {
      for (const m of n.melds) {
        if (swapSlot(m, card, wr) >= 0) { d += 12; reasons.push(`${Eng.nm(n, next)} could use it to take a wild off the table`); break; }
        if ((m.type === 'set' && canAddToSet(m, [card], wr)) || (m.type === 'run' && extendOptions(m, [card], wr).length)) { d += 5; reasons.push(`${Eng.nm(n, next)} could play it on the table`); break; }
      }
    }
    return { d, reasons, next };
  }

  function chooseDiscard(n, u, level) {
    const wr = wildRankFor(n.handNo);
    const hand = n.hands[u];
    let cands = hand.filter(c => !isWild(c, wr));
    if (!cands.length) return { card: hand[0], why: `Discarded the ${cardLabel(hand[0])}. Only wild cards were left.` };
    if (hand.length === 1) return { card: hand[0], why: `Discarded the last card to go out.` };
    if (level === 1) {
      const dead = new Set(analyze(hand, wr).deadCards);
      let pool = cands.filter(c => dead.has(c)); if (!pool.length) pool = cands;
      pool.sort((a, b) => cardPoints(b, wr) - cardPoints(a, wr));
      const pick = pool[Math.floor(rnd() * Math.min(pool.length, 3))];
      return { card: pick, why: `Discarded the ${cardLabel(pick)}.` };
    }
    const someoneClose = n.players.some(p => p !== u && (n.hands[p] || []).length <= 2 && n.laidDown[p]);
    if (level === 3 && someoneClose) {
      const dead = new Set(analyze(hand, wr).deadCards);
      let pool = cands.filter(c => dead.has(c)); if (!pool.length) pool = cands;
      pool.sort((a, b) => (cardPoints(b, wr) - danger(n, u, b).d) - (cardPoints(a, wr) - danger(n, u, a).d));
      return { card: pool[0], why: `Discarded the ${cardLabel(pool[0])}, to keep its points low, because another player is close to going out.` };
    }
    const gone = level === 3 ? goneMap(n) : null;
    let best = null;
    cands.forEach(c => {
      const i = hand.indexOf(c);
      const rest = hand.slice(0, i).concat(hand.slice(i + 1));
      const pot = potential(rest, wr, level, gone);
      const dg = level === 3 ? danger(n, u, c) : { d: 0, reasons: [] };
      const score = pot + dg.d * BOT_CFG.dangerW - cardPoints(c, wr) * 0.05;
      if (!best || score < best.score) best = { card: c, score, pot, dg };
    });
    const c = best.card;
    let why = `Discarded the ${cardLabel(c)}: worth ${cardPoints(c, wr)} points and not close to a book or run.`;
    const kept = cands.filter(x => x !== c && danger(n, u, x).d > 0 && level === 3);
    if (kept.length) why += ` Held on to the ${cardLabel(kept[0])} because ${danger(n, u, kept[0]).reasons[0]}.`;
    return { card: c, why };
  }

  function wantsToDumpWilds(n, u, level) {
    if (level === 1) return true;
    const hand = n.hands[u];
    const wr = wildRankFor(n.handNo);
    const nonWild = hand.filter(c => !isWild(c, wr)).length;
    if (nonWild <= 1) return true; // going out is close
    const someoneClose = n.players.some(p => p !== u && (n.hands[p] || []).length <= 2);
    if (someoneClose) return true;
    if (level === 2) return n.drawPile.length < 12;
    return n.drawPile.length < BOT_CFG.hardWildPile;
  }

  /* Everything after the draw: lay down, play on the table, take wilds, discard. */
  function playTurn(n, u, level, why, opts = {}) {
    const wr = wildRankFor(n.handNo);
    const live = () => n.status === 'playing' && n.players[n.turn] === u;
    for (let guard = 0; guard < 40 && live(); guard++) {
      let changed = false;
      // 1. lay down every book and run in hand
      const a = analyze(n.hands[u], wr);
      for (const m of a.melds) {
        if (!live()) return;
        const meld = Eng.lay(n, u, m.cards, m.type, m.lo);
        why.push(`Laid down ${meldText(meld)}.`); changed = true;
      }
      if (!live()) return;
      if (!n.laidDown[u]) break;
      // 2. take wilds back with real cards
      if (level >= 2 || rnd() < 0.5) {
        outer: for (const c of n.hands[u].slice()) {
          if (isWild(c, wr)) continue;
          for (const m of n.melds) {
            if (swapSlot(m, c, wr) >= 0) {
              const w = Eng.swap(n, u, m.id, c);
              why.push(`Played ${cardLabel(c)} on ${m.owner === u ? 'its own' : Eng.nm(n, m.owner) + "'s"} ${m.type === 'set' ? 'book' : 'run'} and picked up the ${cardLabel(w)}.`);
              changed = true; break outer;
            }
          }
        }
        if (changed) continue;
      }
      // 3. play leftover cards on the table
      for (const c of n.hands[u].slice()) {
        if (!live()) return;
        if (isWild(c, wr)) continue;
        if (level === 1 && rnd() < 0.35) continue;
        for (const m of n.melds) {
          const fits = m.type === 'set' ? canAddToSet(m, [c], wr) : extendOptions(m, [c], wr).length > 0;
          if (!fits) continue;
          if (n.hands[u].length === 1) { /* last card: play it to go out */ }
          Eng.add(n, u, m.id, [c]);
          why.push(`Played ${cardLabel(c)} on ${m.owner === u ? 'its own' : Eng.nm(n, m.owner) + "'s"} ${m.type === 'set' ? RANK_PLURAL[m.rank] : 'run'} to get rid of ${cardPoints(c, wr)} points.`);
          changed = true; break;
        }
      }
      if (!live()) return;
      // 4. wild cards: hold them or unload them
      const wildsInHand = n.hands[u].filter(c => isWild(c, wr));
      if (wildsInHand.length && wantsToDumpWilds(n, u, level)) {
        for (const w of wildsInHand) {
          if (!live()) return;
          const target = n.melds.find(m => m.type === 'set' ? canAddToSet(m, [w], wr) : extendOptions(m, [w], wr).length > 0);
          if (!target) continue;
          Eng.add(n, u, target.id, [w]);
          why.push(`Played the ${cardLabel(w)} on ${target.owner === u ? 'its own' : Eng.nm(n, target.owner) + "'s"} ${target.type === 'set' ? 'book' : 'run'} so it isn't stuck holding 20 points.`);
          changed = true;
        }
      } else if (wildsInHand.length && level >= 2) {
        if (!why.some(t => t.startsWith('Held the wild'))) why.push(`Held the wild ${wildsInHand.length > 1 ? 'cards' : 'card'} to use later.`);
      }
      if (!changed) break;
    }
    if (!live() || opts.noDiscard) return;
    const dc = chooseDiscard(n, u, level);
    Eng.discard(n, u, dc.card);
    why.push(dc.why);
  }

  function takeTurn(n, u, level) {
    const why = [];
    const dec = drawDecision(n, u, level);
    if (dec.take) Eng.draw(n, u, 'discard');
    else {
      try { Eng.draw(n, u, 'deck'); }
      catch (e) { Eng.draw(n, u, 'discard'); }
    }
    why.push(dec.why);
    playTurn(n, u, level, why);
    n.why = n.why || {}; n.why[u] = why;
    return why;
  }

  /* Coach: what a Hard player would do in your seat. */
  function coach(n, u) {
    const wr = wildRankFor(n.handNo);
    if (n.status !== 'playing' || n.players[n.turn] !== u) return null;
    if (n.phase === 'draw') {
      const dec = drawDecision(n, u, 3);
      return { lines: [dec.why.replace(/^Took/, 'Take').replace(/^Drew/, 'Draw').replace('didn\'t make anything', 'doesn\'t help you').replace("didn't help enough", "doesn't help you enough").replace('On average a blind draw was better than', 'A blind draw is likely better than').replace('in hand', 'in your hand')] };
    }
    const clone = JSON.parse(JSON.stringify(n));
    const why = [];
    try { playTurn(clone, u, 3, why); } catch (e) { return { lines: [] }; }
    const lines = why.map(t => t
      .replace(/^Laid down/, 'Lay down')
      .replace(/^Played (.*?) on its own/, 'Play $1 on your own')
      .replace(/^Played/, 'Play')
      .replace(/and picked up/, 'and pick up')
      .replace(/^Held the wild/, 'Hold the wild')
      .replace(/^Discarded the last card to go out\./, 'Discard your last card to go out.')
      .replace(/^Discarded/, 'Then discard')
      .replace(/so it isn't stuck/, "so you aren't stuck")
      .replace(/Held on to/, 'Hold on to'));
    return { lines };
  }

  return { analyze, potential, drawDecision, chooseDiscard, danger, playTurn, takeTurn, coach };
})();
