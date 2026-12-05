/* Token Launch Radar — the dashboard. Vanilla JS, no imports, no network.
   Reads window.RADAR (written next to this page as ../data.js by main.ts) and
   renders: a header with the snapshot's vital signs and a full accounting of
   its 758 protocols, a reprice sandbox, a filterable board of pre-token
   protocols ranked by expected implied value (a fitted launch value times
   the launch odds), a per-protocol detail view with the value breakdown, the
   honest range and the costed farm plan, the fitted model with its held-out
   validation table, and the already-trading comparables it was trained on. */

(function () {
  'use strict';

  var R = window.RADAR;
  var app = document.getElementById('app');
  if (!R || !app) return;

  var M = R.model;
  var PAGE = 200;

  var state = {
    q: '',
    category: 'All',
    chain: 'All',
    watchOnly: false,
    sort: 'implied',
    showAll: false,
    detail: null,
    scale: 1,
    useOdds: true,
  };

  // ------------------------------------------------------------ formatting

  function fmtMoney(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var a = Math.abs(v);
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v).toString();
  }

  function fmtPct(v) {
    if (v === null || v === undefined) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
  }

  function fmtOdds(o) {
    return Math.round(o * 100).toString() + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    return days.toString() + 'd';
  }

  function fmtMult(x) {
    return x.toFixed(2) + 'x';
  }

  function fmtInt(n) {
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // ------------------------------------------------------------ tiny DOM kit

  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  // ------------------------------------------------------------ derived lists

  var categories = [];
  var chainFreq = {};
  R.rows.forEach(function (row) {
    if (row.category && categories.indexOf(row.category) === -1) categories.push(row.category);
    row.chains.forEach(function (c) {
      chainFreq[c] = (chainFreq[c] || 0) + 1;
    });
  });
  categories.sort();
  var chains = Object.keys(chainFreq).sort(function (a, b) {
    return chainFreq[b] - chainFreq[a] || (a < b ? -1 : 1);
  });

  var combinedImplied = R.rows.reduce(function (sum, row) {
    return sum + row.implied_value_usd;
  }, 0);

  var watchCovered = R.rows.filter(function (row) {
    return row.watchlist;
  }).length;

  // ------------------------------------------------------------ the sandbox

  function isRepriced() {
    return state.scale !== 1 || !state.useOdds;
  }

  function effValue(row) {
    if (!isRepriced()) return row.implied_value_usd;
    return Math.max(1, Math.round(row.fitted_value_usd * state.scale * (state.useOdds ? row.odds : 1)));
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var out = R.rows.filter(function (row) {
      if (state.watchOnly && !row.watchlist) return false;
      if (state.category !== 'All' && row.category !== state.category) return false;
      if (state.chain !== 'All' && row.chains.indexOf(state.chain) === -1) return false;
      if (q && row.name.toLowerCase().indexOf(q) === -1 && row.slug.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var by = {
      implied: function (a, b) { return effValue(b) - effValue(a); },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      change: function (a, b) {
        var av = a.change_7d === null ? -Infinity : a.change_7d;
        var bv = b.change_7d === null ? -Infinity : b.change_7d;
        return bv - av;
      },
      age: function (a, b) {
        var av = a.age_days === null ? -1 : a.age_days;
        var bv = b.age_days === null ? -1 : b.age_days;
        return bv - av;
      },
      odds: function (a, b) { return b.odds - a.odds; },
      name: function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; },
    };
    out.sort(by[state.sort] || by.implied);
    return out;
  }

  // ------------------------------------------------------------ board view

  function renderHeader(parent) {
    var head = h('header', 'top');
    var title = h('h1');
    title.appendChild(document.createTextNode('Token Launch Radar'));
    var dot = h('span', 'radar-dot', ' ●');
    title.appendChild(dot);
    head.appendChild(title);
    head.appendChild(
      h(
        'p',
        'subtitle',
        'Protocols with real traction and no token yet, ranked by expected implied value: what the ' +
          'token would be worth if it launched, fitted from the protocols that already trade, times ' +
          'the odds that a launch happens at all. Snapshot of ' +
          R.as_of +
          '.'
      )
    );

    var stats = h('div', 'stats');
    function chip(value, label, cls) {
      var c = h('div', 'chip' + (cls ? ' ' + cls : ''));
      c.appendChild(h('span', 'chip-value', value));
      c.appendChild(h('span', 'chip-label', label));
      return c;
    }
    stats.appendChild(chip(R.counts.protocols.toString(), 'Protocols scanned'));
    stats.appendChild(chip(R.counts.ranked.toString(), 'Pre-token ranked', 'green'));
    stats.appendChild(chip(watchCovered + '/' + R.counts.watchlist, 'Watchlist covered', 'gold'));
    stats.appendChild(chip(fmtMoney(combinedImplied), 'Combined expected value'));
    head.appendChild(stats);
    parent.appendChild(head);
  }

  function renderLedger(parent) {
    var box = h('div', 'ledger');
    var reasonParts = [];
    ['category', 'version', 'name', 'exchange'].forEach(function (k) {
      if (R.set_aside.by_reason[k] > 0) reasonParts.push(k + ' ' + R.set_aside.by_reason[k]);
    });
    box.appendChild(
      h(
        'p',
        null,
        'All ' +
          R.counts.protocols +
          ' protocols accounted for: ' +
          R.counts.ranked +
          ' ranked on the board · ' +
          R.counts.tokenized +
          ' already trading (the model\u2019s training set and comparables) · ' +
          R.set_aside.total +
          ' pre-token set aside by the watchlist\u2019s own rules (' +
          reasonParts.join(' · ') +
          ') — wrapped, staked, bridged, versioned and exchange products whose token story already trades, or is not a launch of their own.'
      )
    );
    var bar = h('div', 'ledger-bar');
    function seg(cls, n) {
      var s = h('span', cls);
      s.style.width = (n / R.counts.protocols) * 100 + '%';
      return s;
    }
    bar.appendChild(seg('seg-ranked', R.counts.ranked));
    bar.appendChild(seg('seg-live', R.counts.tokenized));
    bar.appendChild(seg('seg-aside', R.set_aside.total));
    box.appendChild(bar);
    parent.appendChild(box);
  }

  function renderControls(parent, onChange) {
    var bar = h('div', 'controls');

    var search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search name or slug…';
    search.value = state.q;
    search.addEventListener('input', function () {
      state.q = search.value;
      state.showAll = false;
      onChange();
    });
    bar.appendChild(search);

    function select(options, value, apply) {
      var sel = document.createElement('select');
      options.forEach(function (opt) {
        var o = document.createElement('option');
        o.value = opt;
        o.textContent = opt;
        sel.appendChild(o);
      });
      sel.value = value;
      sel.addEventListener('change', function () {
        apply(sel.value);
        state.showAll = false;
        onChange();
      });
      return sel;
    }

    bar.appendChild(select(['All'].concat(categories), state.category, function (v) { state.category = v; }));
    bar.appendChild(select(['All'].concat(chains), state.chain, function (v) { state.chain = v; }));

    var checkLabel = h('label', 'check');
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = state.watchOnly;
    box.addEventListener('change', function () {
      state.watchOnly = box.checked;
      state.showAll = false;
      onChange();
    });
    checkLabel.appendChild(box);
    checkLabel.appendChild(document.createTextNode('Watchlist only'));
    bar.appendChild(checkLabel);

    var sortSel = document.createElement('select');
    [
      ['implied', 'Sort: expected value'],
      ['tvl', 'Sort: TVL'],
      ['change', 'Sort: 7d change'],
      ['age', 'Sort: age'],
      ['odds', 'Sort: launch odds'],
      ['name', 'Sort: name A–Z'],
    ].forEach(function (pair) {
      var o = document.createElement('option');
      o.value = pair[0];
      o.textContent = pair[1];
      sortSel.appendChild(o);
    });
    sortSel.value = state.sort;
    sortSel.addEventListener('change', function () {
      state.sort = sortSel.value;
      state.showAll = false;
      onChange();
    });
    bar.appendChild(sortSel);

    parent.appendChild(bar);
    return bar;
  }

  function renderSandbox(parent, onChange) {
    var box = h('div', 'sandbox');
    box.appendChild(h('span', 'sandbox-title', 'Reprice sandbox'));

    var sliderLabel = h('label', 'sandbox-item');
    sliderLabel.appendChild(document.createTextNode('Value scale '));
    var sliderVal = h('span', 'sandbox-val', '×' + state.scale.toFixed(2));
    var slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0.5';
    slider.max = '2';
    slider.step = '0.05';
    slider.value = state.scale.toString();
    slider.addEventListener('input', function () {
      state.scale = parseFloat(slider.value);
      sliderVal.textContent = '×' + state.scale.toFixed(2);
      onChange();
    });
    sliderLabel.appendChild(slider);
    sliderLabel.appendChild(sliderVal);
    box.appendChild(sliderLabel);

    var oddsLabel = h('label', 'check');
    var oddsBox = document.createElement('input');
    oddsBox.type = 'checkbox';
    oddsBox.checked = state.useOdds;
    oddsBox.addEventListener('change', function () {
      state.useOdds = oddsBox.checked;
      onChange();
    });
    oddsLabel.appendChild(oddsBox);
    oddsLabel.appendChild(document.createTextNode('Apply launch odds'));
    box.appendChild(oddsLabel);

    var reset = h('button', null, 'Reset');
    reset.addEventListener('click', function () {
      state.scale = 1;
      state.useOdds = true;
      slider.value = '1';
      sliderVal.textContent = '×1.00';
      oddsBox.checked = true;
      onChange();
    });
    box.appendChild(reset);

    box.appendChild(
      h('span', 'sandbox-note', 'Sandbox only: it rescales every fitted value and can drop the odds discount to show the board underneath. The official board never changes.')
    );
    parent.appendChild(box);
  }

  function boardRow(row) {
    var tr = h('tr');
    tr.appendChild(h('td', 'rank', '#' + row.rank));

    var nameCell = h('td');
    var nameLine = h('span', 'proto-name', row.name);
    if (row.watchlist) {
      var badge = h('span', 'badge watchlist', 'Watchlist');
      nameLine.appendChild(badge);
    }
    nameCell.appendChild(nameLine);
    nameCell.appendChild(h('span', 'proto-slug', row.slug));
    tr.appendChild(nameCell);

    tr.appendChild(h('td', null, row.category || '—'));

    var chainText = row.chains.slice(0, 2).join(', ');
    if (row.chains.length > 2) chainText += ' +' + (row.chains.length - 2);
    tr.appendChild(h('td', null, chainText || '—'));

    tr.appendChild(h('td', 'num', fmtMoney(row.tvl_usd)));

    var pct = h('td', 'num', fmtPct(row.change_7d));
    if (row.change_7d !== null) pct.className += row.change_7d >= 0 ? ' pos' : ' neg';
    tr.appendChild(pct);

    tr.appendChild(h('td', 'num', fmtAge(row.age_days)));
    tr.appendChild(h('td', 'num', fmtOdds(row.odds)));
    tr.appendChild(h('td', 'num implied' + (isRepriced() ? ' repriced' : ''), fmtMoney(effValue(row))));

    tr.addEventListener('click', function () {
      state.detail = row.slug;
      render();
      window.scrollTo(0, 0);
    });
    return tr;
  }

  function renderBoardTable(parent, rows) {
    var table = h('table', 'board');
    var thead = h('thead');
    var hrow = h('tr');
    [
      ['Rank', null],
      ['Protocol', null],
      ['Category', null],
      ['Chains', null],
      ['TVL', 'num'],
      ['7d %', 'num'],
      ['Age', 'num'],
      ['Odds', 'num'],
      [isRepriced() ? 'Repriced value' : 'Expected value', 'num'],
    ].forEach(function (pair) {
      hrow.appendChild(h('th', pair[1], pair[0]));
    });
    thead.appendChild(hrow);
    table.appendChild(thead);

    var tbody = h('tbody');
    var shown = state.showAll ? rows : rows.slice(0, PAGE);
    shown.forEach(function (row) {
      tbody.appendChild(boardRow(row));
    });
    table.appendChild(tbody);
    parent.appendChild(table);

    if (!state.showAll && rows.length > PAGE) {
      var wrap = h('div', 'show-all-row');
      var btn = h('button', null, 'Show all ' + rows.length + ' rows');
      btn.addEventListener('click', function () {
        state.showAll = true;
        render();
      });
      wrap.appendChild(btn);
      parent.appendChild(wrap);
    }
  }

  function renderSelfCheck(parent) {
    if (!R.self_check || !R.self_check.lines) return;
    var box = h('div', 'selfcheck');
    R.self_check.lines.forEach(function (line) {
      box.appendChild(h('p', null, line));
    });
    parent.appendChild(box);
  }

  function renderModel(parent) {
    var panel = h('section', 'panel');
    panel.appendChild(h('h2', null, 'How the expected value is fitted — and checked'));
    panel.appendChild(
      h(
        'p',
        null,
        'Two steps, both from the snapshot\u2019s own numbers. First, a fitted value: on the ' +
          M.training_size +
          ' protocols that already trade with a Gecko id and a real market cap, log(market cap) is ' +
          'fitted by least squares. Second, launch odds: a survival curve — the probability a protocol ' +
          'has launched by a given age, fitted as a logistic model on every protocol whose listing day ' +
          'is known — turned into the conditional probability of launching within the next 365 days, ' +
          'given it has not launched yet. Expected value = fitted value × odds, so a protocol is ' +
          'discounted both for what its token would be worth and for whether it launches one at all.'
      )
    );

    var c = M.coefficients;
    function term(coef, label) {
      return (coef < 0 ? ' − ' : ' + ') + Math.abs(coef).toFixed(3) + ' × ' + label;
    }
    var eq = 'log(market cap) = ' + c.intercept.toFixed(3) + term(c.log_tvl, 'log(TVL)');
    if (c.growth !== null) eq += term(c.growth, '7-day growth');
    if (c.log_age !== null) eq += term(c.log_age, 'log(age in days)');
    if (M.uses_category) eq += ' + category offset';
    var lines = h('div', 'model-lines');
    var l = h('div', 'line');
    l.appendChild(h('span', 'what', 'Fitted model (' + M.selected_label + ', fitted on all ' + M.training_size + ' trading protocols)'));
    l.appendChild(h('span', 'amount', eq));
    lines.appendChild(l);
    panel.appendChild(lines);

    panel.appendChild(
      h(
        'p',
        null,
        'Every candidate term had to earn its place out of sample: five folds by slug hash, two ' +
          'different salts, ten holdout sets, each protocol predicted only by models that never saw ' +
          'it. The winner has the lowest median absolute log error on held-out data; ties go to the ' +
          'simpler model. Terms that did not generalise were dropped, and the table shows it.'
      )
    );

    var table = h('table', 'mini');
    var thead = h('thead');
    var hrow = h('tr');
    ['Candidate model', 'Features', 'Holdout error', 'Typical miss', 'Verdict'].forEach(function (label, i) {
      hrow.appendChild(h('th', i >= 2 && i <= 3 ? 'num' : null, label));
    });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = h('tbody');
    M.candidates.forEach(function (cand) {
      var tr = h('tr');
      tr.appendChild(h('td', null, cand.label));
      tr.appendChild(h('td', null, cand.features));
      tr.appendChild(h('td', 'num', cand.holdout_error.toFixed(4)));
      tr.appendChild(h('td', 'num', '×' + Math.exp(cand.holdout_error).toFixed(2)));
      tr.appendChild(h('td', cand.selected ? 'sel' : null, cand.selected ? 'Selected' : 'Dropped'));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    panel.appendChild(table);

    var O = M.odds_model;
    if (O) {
      panel.appendChild(h('h2', null, 'Launch odds — a base rate with a leash, held to the same standard'));
      panel.appendChild(
        h(
          'p',
          null,
          'The odds had to earn their place the same way: every candidate below is fitted on the ' +
            O.train_size +
            ' protocols whose listing day is known, scored by Brier score on held-out data — ten folds ' +
            'by slug hash, two salts, twenty holdout sets, each protocol predicted only by models that ' +
            'never saw it. The survival curve is the best fit of the three — and its raw ' +
            O.horizon_days +
            '-day conditional probability, printed on its own, compresses every odd on the board into a ' +
            'narrow low band. The shipped odds (' +
            O.selected_label +
            ') scores ' +
            O.brier_holdout.toFixed(4) +
            ' against ' +
            O.brier_base_rate.toFixed(4) +
            ' for the base rate on the same holdouts. Walk-forward by listing date — fitted on the ' +
            'earlier-listed half only, scored on the later-listed half at ages younger than any it ' +
            'trained on — it scores ' +
            O.brier_walkforward.toFixed(4) +
            ' against ' +
            O.brier_walkforward_base.toFixed(4) +
            ' for that half\u2019s base rate. The shipped odds keep the cell base rate as the skeleton ' +
            'and let the survival conditional correct it by at most 0.05 in either direction.'
        )
      );
      var ot = h('table', 'mini');
      var ohead = h('thead');
      var orow = h('tr');
      ['Odds candidate', 'Features', 'Holdout Brier', 'Verdict'].forEach(function (label, i) {
        orow.appendChild(h('th', i === 2 ? 'num' : null, label));
      });
      ohead.appendChild(orow);
      ot.appendChild(ohead);
      var obody = h('tbody');
      O.candidates.forEach(function (cand) {
        var tr = h('tr');
        tr.appendChild(h('td', null, cand.label));
        tr.appendChild(h('td', null, cand.features));
        tr.appendChild(h('td', 'num', cand.brier.toFixed(4)));
        tr.appendChild(h('td', cand.selected ? 'sel' : null, cand.selected ? 'Selected' : 'Dropped'));
        obody.appendChild(tr);
      });
      ot.appendChild(obody);
      panel.appendChild(ot);
    }

    panel.appendChild(
      h(
        'p',
        'note',
        'Honest ranges: each row\u2019s range is the fitted value scaled by the winner\u2019s own held-out ' +
          'residuals — the middle half of its out-of-sample predictions landed between ×' +
          Math.exp(M.residual_q25).toFixed(2) +
          ' and ×' +
          Math.exp(M.residual_q75).toFixed(2) +
          ' of the actual market cap — then discounted by the same odds. For reference, ' +
          Math.round(M.global_odds * 100) +
          '% of all protocols in the snapshot already have a token; a protocol whose listing day is ' +
          'unknown takes the median conditional odds of the pre-token protocols the survival model ' +
          'was fitted on.'
      )
    );

    if (M.uses_category && M.category_offsets.length) {
      panel.appendChild(h('h2', null, 'Category offsets in the fitted model'));
      var ot = h('table', 'mini');
      var ohead = h('thead');
      var orow = h('tr');
      ['Category', 'Offset (log points)', 'Trading samples'].forEach(function (label, i) {
        orow.appendChild(h('th', i === 0 ? null : 'num', label));
      });
      ohead.appendChild(orow);
      ot.appendChild(ohead);
      var obody = h('tbody');
      M.category_offsets.forEach(function (o) {
        var tr = h('tr');
        tr.appendChild(h('td', null, o.category));
        tr.appendChild(h('td', 'num', (o.offset >= 0 ? '+' : '') + o.offset.toFixed(3)));
        tr.appendChild(h('td', 'num', o.samples.toString()));
        obody.appendChild(tr);
      });
      ot.appendChild(obody);
      panel.appendChild(ot);
    }

    panel.appendChild(h('h2', null, 'For reference: the raw category multiples'));
    panel.appendChild(
      h(
        'p',
        'note',
        'The simpler anchor this model replaces: each category\u2019s median market cap / TVL among its ' +
          'trading peers, shrunk toward the global median. Kept on the page so the fitted model can be ' +
          'eyeballed against the rule of thumb.'
      )
    );
    var withSamples = R.multiples
      .filter(function (m) { return m.samples > 0; })
      .slice()
      .sort(function (a, b) { return b.multiple - a.multiple; })
      .slice(0, 18);
    var mt = h('table', 'mini');
    var mhead = h('thead');
    var mrow = h('tr');
    ['Category', 'Multiple', 'Trading peers'].forEach(function (label, i) {
      mrow.appendChild(h('th', i === 0 ? null : 'num', label));
    });
    mhead.appendChild(mrow);
    mt.appendChild(mhead);
    var mbody = h('tbody');
    withSamples.forEach(function (m) {
      var tr = h('tr');
      tr.appendChild(h('td', null, m.category));
      tr.appendChild(h('td', 'num', fmtMult(m.multiple)));
      tr.appendChild(h('td', 'num', m.samples.toString()));
      mbody.appendChild(tr);
    });
    mt.appendChild(mbody);
    panel.appendChild(mt);
    parent.appendChild(panel);
  }

  function renderLive(parent) {
    var panel = h('section', 'panel');
    panel.appendChild(h('h2', null, 'Already trading — the comparables'));
    panel.appendChild(
      h(
        'p',
        'note',
        'These ' +
          R.counts.tokenized +
          ' protocols already have a token. They are not on the board; they train it. The fitted ' +
          'model above is learned from the ' +
          M.training_size +
          ' of them that carry a Gecko id and a real market cap, and the launch odds are counted ' +
          'over all of them.'
      )
    );
    var table = h('table', 'live');
    var thead = h('thead');
    var hrow = h('tr');
    [
      ['Protocol', null],
      ['Symbol', null],
      ['TVL', 'num'],
      ['Market cap', 'num'],
      ['Mcap / TVL', 'num'],
    ].forEach(function (pair) {
      hrow.appendChild(h('th', pair[1], pair[0]));
    });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = h('tbody');
    R.live.slice(0, 25).forEach(function (row) {
      var tr = h('tr');
      tr.appendChild(h('td', null, row.name));
      tr.appendChild(h('td', 'symbol', row.symbol || '—'));
      tr.appendChild(h('td', 'num', fmtMoney(row.tvl_usd)));
      tr.appendChild(h('td', 'num', fmtMoney(row.mcap_usd)));
      tr.appendChild(h('td', 'num', row.multiple === null ? '—' : fmtMult(row.multiple)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    panel.appendChild(table);
    parent.appendChild(panel);
  }

  function renderFooter(parent) {
    var foot = h('footer');
    foot.appendChild(
      h(
        'p',
        null,
        'Data: DefiLlama protocol snapshot, ' +
          R.as_of +
          '. Expected values are model estimates — a fitted launch value times the modelled odds of ' +
          'a launch — not predictions, and none of this is financial advice.'
      )
    );
    parent.appendChild(foot);
  }

  function renderBoard() {
    renderHeader(app);
    renderLedger(app);
    renderSelfCheck(app);
    var tableHost = h('div');
    var countHost = h('div');

    function paint() {
      clear(tableHost);
      clear(countHost);
      var rows = filteredRows();
      var note =
        'Showing ' +
        Math.min(rows.length, state.showAll ? rows.length : PAGE) +
        ' of ' +
        rows.length +
        ' protocols. Click a row for its value breakdown and farm plan.';
      if (isRepriced()) {
        note +=
          ' Reprice sandbox is on (scale ×' +
          state.scale.toFixed(2) +
          ', odds ' +
          (state.useOdds ? 'applied' : 'dropped') +
          '): values and order are the sandbox\u2019s; official ranks are unchanged.';
      }
      countHost.appendChild(h('p', 'note', note));
      renderBoardTable(tableHost, rows);
    }

    renderControls(app, paint);
    renderSandbox(app, paint);
    app.appendChild(countHost);
    app.appendChild(tableHost);
    paint();
    renderModel(app);
    renderLive(app);
    renderFooter(app);
  }

  // ------------------------------------------------------------ detail view

  function findRow(slug) {
    for (var i = 0; i < R.rows.length; i++) {
      if (R.rows[i].slug === slug) return R.rows[i];
    }
    return null;
  }

  function rangeBar(row) {
    var wrap = h('div', 'range-wrap');
    var lo = Math.max(1, row.value_lo_usd);
    var hi = Math.max(lo + 1, row.value_hi_usd);
    var mid = row.implied_value_usd;
    var min = Math.log(lo / 2);
    var max = Math.log(hi * 2);
    function pos(v) {
      return (((Math.log(Math.max(1, v)) - min) / (max - min)) * 100).toFixed(1) + '%';
    }
    var bar = h('div', 'range-bar');
    var seg = h('div', 'range-seg');
    seg.style.left = pos(lo);
    seg.style.width = (((Math.log(hi) - Math.log(lo)) / (max - min)) * 100).toFixed(1) + '%';
    var dot = h('div', 'range-dot');
    dot.style.left = pos(mid);
    bar.appendChild(seg);
    bar.appendChild(dot);
    wrap.appendChild(bar);
    var labels = h('div', 'range-labels');
    labels.appendChild(h('span', null, fmtMoney(lo)));
    labels.appendChild(h('span', null, 'expected ' + fmtMoney(mid)));
    labels.appendChild(h('span', null, fmtMoney(hi)));
    wrap.appendChild(labels);
    return wrap;
  }

  function renderDetail(row) {
    var back = h('button', null, '← Back to the board');
    back.addEventListener('click', function () {
      state.detail = null;
      render();
    });
    app.appendChild(back);

    var head = h('div', 'detail-head');
    var title = h('h1', null, row.name);
    if (row.watchlist) title.appendChild(h('span', 'badge watchlist', 'Watchlist'));
    head.appendChild(title);
    var slugLine = h('p', 'slug');
    if (row.category) slugLine.appendChild(h('span', 'badge category', row.category));
    slugLine.appendChild(document.createTextNode(row.slug + ' · rank #' + row.rank + ' of ' + R.rows.length));
    head.appendChild(slugLine);
    app.appendChild(head);

    var grid = h('div', 'stat-grid');
    function stat(k, v) {
      var s = h('div', 'stat');
      s.appendChild(h('span', 'k', k));
      s.appendChild(h('span', 'v', v));
      return s;
    }
    grid.appendChild(stat('TVL', fmtMoney(row.tvl_usd)));
    grid.appendChild(stat('7d change', fmtPct(row.change_7d)));
    grid.appendChild(stat('Age', fmtAge(row.age_days)));
    grid.appendChild(stat('Chains', row.chains.join(', ') || '—'));
    grid.appendChild(stat('Launch odds', fmtOdds(row.odds)));
    grid.appendChild(stat('Expected value', fmtMoney(row.implied_value_usd)));
    app.appendChild(grid);

    var panel = h('section', 'panel');
    panel.appendChild(h('h2', null, 'Value model'));
    var lines = h('div', 'model-lines');
    function line(what, amount, cls) {
      var l = h('div', 'line' + (cls ? ' ' + cls : ''));
      l.appendChild(h('span', 'what', what));
      l.appendChild(h('span', 'amount', amount));
      return l;
    }
    lines.appendChild(line('Fitted value if it launches (' + M.selected_label + ' model)', fmtMoney(row.fitted_value_usd)));
    lines.appendChild(line('× launch odds — survival model, next 365 days', fmtOdds(row.odds)));
    lines.appendChild(line('= expected implied value', fmtMoney(row.implied_value_usd), 'total'));
    panel.appendChild(lines);
    panel.appendChild(rangeBar(row));
    panel.appendChild(
      h(
        'p',
        'note',
        'The bar is the honest range: the middle half of the model\u2019s held-out predictions, scaled ' +
          'onto this protocol and discounted by the same odds. It is wide because launches are — the ' +
          'point estimate ranks the board, the range says how much to trust it.'
      )
    );
    app.appendChild(panel);

    var plan = h('section', 'panel');
    plan.appendChild(h('h2', null, 'Farm plan'));
    var cost = row.cost;
    plan.appendChild(
      h(
        'div',
        'cost-line',
        'Costed plan: $' +
          cost.gas_usd +
          ' gas + $' +
          cost.friction_usd +
          ' friction on $' +
          fmtInt(cost.capital_usd) +
          ' of working capital over about ' +
          cost.weeks +
          ' weeks — $' +
          cost.total_cost_usd +
          ' all in. Expected airdrop slice on the plan\u2019s stated assumptions: ' +
          fmtMoney(cost.expected_reward_usd) +
          ', which ' +
          (cost.covers_costs ? 'covers those costs.' : 'does not cover those costs.')
      )
    );
    var ol = h('ol', 'steps');
    row.farm_steps.forEach(function (step) {
      ol.appendChild(h('li', null, step));
    });
    plan.appendChild(ol);
    plan.appendChild(
      h('p', 'note', 'A starting plan sized to this protocol, not financial advice. Never farm with money you cannot afford to lock up, and re-check the protocol\u2019s official channels before acting.')
    );
    app.appendChild(plan);

    renderFooter(app);
  }

  // ------------------------------------------------------------ go

  function render() {
    clear(app);
    if (state.detail) {
      var row = findRow(state.detail);
      if (row) {
        renderDetail(row);
        return;
      }
      state.detail = null;
    }
    renderBoard();
  }

  render();
})();
