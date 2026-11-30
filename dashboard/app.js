/* Token Launch Radar — the dashboard. Vanilla JS, no imports, no network.
   Reads window.RADAR (written next to this page as ../data.js by main.ts) and
   renders: a header with the snapshot's vital signs, the value model and its
   category multiples, a filterable board of pre-token protocols, a per-protocol
   detail view with the value breakdown and the farm plan, and the already-
   trading comparables the multiples were learned from. */

(function () {
  'use strict';

  var R = window.RADAR;
  var app = document.getElementById('app');
  if (!R || !app) return;

  var PAGE = 200;

  var state = {
    q: '',
    category: 'All',
    chain: 'All',
    watchOnly: false,
    sort: 'implied',
    showAll: false,
    detail: null,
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

  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    return days.toString() + 'd';
  }

  function fmtMult(x) {
    return x.toFixed(2) + 'x';
  }

  // ------------------------------------------------------------ tiny DOM kit

  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function append(parent) {
    for (var i = 1; i < arguments.length; i++) {
      if (arguments[i]) parent.appendChild(arguments[i]);
    }
    return parent;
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
      implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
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
      multiple: function (a, b) { return b.multiple_used - a.multiple_used; },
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
        'Protocols with real traction and no token yet, ranked by what that token might be worth. Snapshot of ' +
          R.as_of +
          ': ' +
          R.counts.protocols +
          ' protocols scanned, ' +
          R.counts.tokenized +
          ' already trading and set aside as comparables.'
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
    stats.appendChild(chip((R.counts.ranked !== undefined ? R.counts.ranked : R.counts.pre_token).toString(), 'Pre-token ranked', 'green'));
    stats.appendChild(chip(watchCovered + '/' + R.counts.watchlist, 'Watchlist covered', 'gold'));
    stats.appendChild(chip(fmtMoney(combinedImplied), 'Combined implied value'));
    head.appendChild(stats);
    parent.appendChild(head);
  }

  function renderModel(parent) {
    var panel = h('section', 'panel');
    panel.appendChild(h('h2', null, 'How implied value is derived'));
    panel.appendChild(
      h(
        'p',
        null,
        'Every protocol that already trades shows what the market pays per dollar of TVL in its category. ' +
          'A pre-token protocol is priced off that category multiple — the median market cap / TVL of its ' +
          'trading peers, shrunk toward the global median when the sample is small — multiplied by its own ' +
          'TVL, then adjusted for its 7-day TVL growth (a rising protocol is worth more than a shrinking ' +
          'one) and for its track record (a protocol that has run for years is priced closer to its peers ' +
          'than one that appeared last month).'
      )
    );

    if (R.set_aside) {
      var reasonParts = [];
      ['category', 'version', 'name', 'exchange'].forEach(function (k) {
        if (R.set_aside.by_reason[k] > 0) reasonParts.push(k + ' ' + R.set_aside.by_reason[k]);
      });
      panel.appendChild(
        h(
          'p',
          'note',
          R.set_aside.total +
            ' pre-token protocols are set aside, not ranked: wrapped, staked or bridged products of tokens ' +
            'that already trade, versioned duplicates and exchange products — the same rule that builds ' +
            'the watchlist.' +
            (reasonParts.length ? ' By reason: ' + reasonParts.join(' · ') + '.' : '')
        )
      );
    }

    var withSamples = R.multiples
      .filter(function (m) { return m.samples > 0; })
      .slice()
      .sort(function (a, b) { return b.multiple - a.multiple; })
      .slice(0, 18);

    var table = h('table', 'mini');
    var thead = h('thead');
    var hrow = h('tr');
    ['Category', 'Multiple', 'Trading peers'].forEach(function (label, i) {
      hrow.appendChild(h('th', i === 0 ? null : 'num', label));
    });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = h('tbody');
    withSamples.forEach(function (m) {
      var tr = h('tr');
      tr.appendChild(h('td', null, m.category));
      tr.appendChild(h('td', 'num', fmtMult(m.multiple)));
      tr.appendChild(h('td', 'num', m.samples.toString()));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    panel.appendChild(table);
    parent.appendChild(panel);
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
      ['implied', 'Sort: implied value'],
      ['tvl', 'Sort: TVL'],
      ['change', 'Sort: 7d change'],
      ['age', 'Sort: age'],
      ['multiple', 'Sort: category multiple'],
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
    tr.appendChild(h('td', 'num', fmtMult(row.multiple_used)));
    tr.appendChild(h('td', 'num implied', fmtMoney(row.implied_value_usd)));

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
      ['Mult', 'num'],
      ['Implied value', 'num'],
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

  function renderLive(parent) {
    var panel = h('section', 'panel');
    panel.appendChild(h('h2', null, 'Already trading — the comparables'));
    panel.appendChild(
      h(
        'p',
        'note',
        'These ' +
          R.counts.tokenized +
          ' protocols already have a token. They are not on the board; they anchor it. ' +
          'Each category multiple above is the median of these market cap / TVL ratios, so the ' +
          'pre-token estimates are priced the way the market already prices their peers.'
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
      var nameCell = h('td', null, row.name);
      tr.appendChild(nameCell);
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
          '. Implied values are model estimates of a future token\u2019s market value, not predictions that a token will launch.'
      )
    );
    parent.appendChild(foot);
  }

  function renderBoard() {
    renderHeader(app);
    var tableHost = h('div');
    var countHost = h('div');

    function paint() {
      clear(tableHost);
      clear(countHost);
      var rows = filteredRows();
      countHost.appendChild(
        h('p', 'note', 'Showing ' + Math.min(rows.length, state.showAll ? rows.length : PAGE) + ' of ' + rows.length + ' protocols. Click a row for its value breakdown and farm plan.')
      );
      renderBoardTable(tableHost, rows);
    }

    renderControls(app, paint);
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
    grid.appendChild(stat('Status', 'Records no token yet'));
    grid.appendChild(stat('Implied value', fmtMoney(row.implied_value_usd)));
    app.appendChild(grid);

    var panel = h('section', 'panel');
    panel.appendChild(h('h2', null, 'Value model'));
    var lines = h('div', 'model-lines');
    var base = row.tvl_usd * row.multiple_used;
    function line(what, amount, cls) {
      var l = h('div', 'line' + (cls ? ' ' + cls : ''));
      l.appendChild(h('span', 'what', what));
      l.appendChild(h('span', 'amount', amount));
      return l;
    }
    lines.appendChild(line('TVL × category multiple (' + fmtMult(row.multiple_used) + ')', fmtMoney(base)));
    lines.appendChild(line('× growth adjustment (7d TVL)', '×' + row.growth_mult.toFixed(3)));
    lines.appendChild(line('× maturity adjustment (track record)', '×' + row.maturity_mult.toFixed(3)));
    lines.appendChild(line('= implied value', fmtMoney(row.implied_value_usd), 'total'));
    panel.appendChild(lines);
    panel.appendChild(
      h(
        'p',
        'note',
        'The multiple is the shrunk median market cap / TVL of already-trading ' +
          (row.category || 'protocols') +
          ' peers. Growth lifts the estimate when TVL is rising and cuts it when TVL is shrinking; maturity ' +
          'discounts young protocols and fades as the track record lengthens.'
      )
    );
    app.appendChild(panel);

    var plan = h('section', 'panel');
    plan.appendChild(h('h2', null, 'Farm plan'));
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
