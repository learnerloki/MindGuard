/**
 * MindGuard Clinical Longitudinal Chart Engine
 * Pure SVG visualization with accessible data table toggle and time-range filtering.
 * Strict CSP compliant: zero external libraries, zero inline HTML style attributes.
 */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var node = document.getElementById('dash-data');
  if (!node) return;

  var rawData = [];
  try {
    rawData = JSON.parse(node.textContent);
  } catch (e) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('Failed to parse dashboard chart data:', e);
    }
    return;
  }
  if (!rawData || !rawData.length) return;

  var currentData = rawData.slice();

  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function text(parent, x, y, s, anchor, fill) {
    var t = el('text', {
      x: x,
      y: y,
      'text-anchor': anchor || 'middle',
      fill: fill || 'var(--muted)',
      'font-size': '11px',
      'font-family': 'var(--font-sans)'
    }, parent);
    t.textContent = s;
    return t;
  }

  function svg(box, w, h) {
    box.textContent = '';
    return el('svg', {
      viewBox: '0 0 ' + w + ' ' + h,
      preserveAspectRatio: 'xMidYMid meet',
      class: 'chart-svg'
    }, box);
  }

  function xs(n, l, r) {
    return function (i) { return n === 1 ? (l + r) / 2 : l + (r - l) * i / (n - 1); };
  }

  function legend(box, items) {
    var lg = document.createElement('div');
    lg.className = 'legend';
    items.forEach(function (it) {
      var sp = document.createElement('span');
      if (it[1]) {
        var sw = document.createElement('i');
        sw.className = 'legend-swatch ' + it[1];
        sw.setAttribute('aria-hidden', 'true');
        sp.appendChild(sw);
      }
      sp.appendChild(document.createTextNode(it[0]));
      lg.appendChild(sp);
    });
    box.appendChild(lg);
  }

  function labelEvery(n) {
    return Math.max(1, Math.ceil(n / 8));
  }

  function renderEmptyChart(box, message) {
    box.textContent = '';
    var empty = document.createElement('div');
    empty.className = 'chart-empty';
    empty.textContent = message;
    box.appendChild(empty);
  }

  // Accessible Chart Tooltip
  var tooltip = document.getElementById('chart-tooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'chart-tooltip';
    tooltip.className = 'chart-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltip);
  }

  function positionTooltip(x, y) {
    var vw = document.documentElement.clientWidth || window.innerWidth || 320;
    var tw = tooltip.offsetWidth || 200;
    var scrollX = window.scrollX || 0;
    var minX = scrollX + 8;
    var maxX = Math.max(minX, scrollX + vw - tw - 8);
    var left = Math.max(minX, Math.min(x + 12, maxX));
    tooltip.style.left = left + 'px';
    tooltip.style.top = Math.max(8, y - 38) + 'px';
  }

  function showTooltip(e, content) {
    tooltip.textContent = content;
    tooltip.style.display = 'block';
    if (e.pageX !== undefined) {
      positionTooltip(e.pageX, e.pageY);
    } else if (e.target && e.target.getBoundingClientRect) {
      var rect = e.target.getBoundingClientRect();
      positionTooltip(rect.left + window.scrollX, rect.top + window.scrollY);
    }
  }

  function hideTooltip() {
    tooltip.style.display = 'none';
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && tooltip.style.display === 'block') {
      hideTooltip();
    }
  });

  function renderRiskChart(data) {
    var box = document.getElementById('chart-risk');
    if (!box) return;
    if (!data.length) {
      renderEmptyChart(box, 'No check-ins recorded in this timeframe. Select a wider window or complete a new check-in.');
      return;
    }

    var W = 760, H = 264, L = 44, R = 18, T = 16, B = 34;
    var s = svg(box, W, H), n = data.length, X = xs(n, L, W - R);
    var Y = function (val) { return T + (H - T - B) * (1 - val / 100); };

    // Clinical Triage Bands + subtle right-aligned labels
    [
      [0, 30, 'low-bg', 'low', 'Low'],
      [30, 55, 'moderate-bg', 'moderate', 'Moderate'],
      [55, 75, 'elevated-bg', 'elevated', 'Elevated'],
      [75, 100, 'high-bg', 'high', 'High']
    ].forEach(function (b) {
      el('rect', {
        x: L,
        y: Y(b[1]),
        width: W - L - R,
        height: Y(b[0]) - Y(b[1]),
        fill: 'var(--' + b[2] + ')',
        opacity: '0.75'
      }, s);
      text(s, W - R - 6, Y((b[0] + b[1]) / 2) + 4, b[4], 'end', 'var(--' + b[3] + ')');
    });

    // Reference Grid Lines
    [0, 30, 55, 75, 100].forEach(function (g) {
      el('line', {
        x1: L,
        x2: W - R,
        y1: Y(g),
        y2: Y(g),
        stroke: 'var(--line)',
        'stroke-width': '1',
        'stroke-dasharray': '3 3'
      }, s);
      text(s, L - 8, Y(g) + 4, g, 'end');
    });

    // Temporal X-axis labels
    var step = labelEvery(n);
    var minGap = Math.max(1, Math.ceil(step * 0.6));
    data.forEach(function (d, i) {
      if ((i % step === 0 && (n - 1 - i) >= minGap) || i === n - 1) {
        text(s, X(i), H - 10, d.date, i === n - 1 && n > 1 ? 'end' : 'middle');
      }
    });

    // Moving average area + trend line
    var maPoints = data.map(function (d, i) {
      return (i ? 'L' : 'M') + X(i) + ' ' + Y(d.moving_avg);
    }).join(' ');

    if (n > 1) {
      var areaPath = maPoints + ' L' + X(n - 1) + ' ' + Y(0) + ' L' + X(0) + ' ' + Y(0) + ' Z';
      el('path', {
        d: areaPath,
        fill: 'var(--brand)',
        opacity: '0.09'
      }, s);
    }

    el('path', {
      d: maPoints,
      fill: 'none',
      stroke: 'var(--brand)',
      'stroke-width': 2.5,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    }, s);

    // Discrete Check-in Points
    data.forEach(function (d, i) {
      var a = el('a', { href: '/checkin/' + d.id, 'aria-label': d.date + ' score ' + Math.round(d.risk) + ' ' + d.level }, s);

      var dot = el('circle', {
        cx: X(i),
        cy: Y(d.risk),
        r: 5,
        fill: 'var(--' + d.level + ')',
        stroke: 'var(--surface)',
        'stroke-width': 2,
        class: 'chart-dot'
      }, a);

      var content = d.date + ': Score ' + Math.round(d.risk) + '/100 (' + d.level + '). Mood: ' + d.mood + '/5' +
        (d.sleep != null ? '. Sleep: ' + d.sleep + 'h' : '');
      el('title', {}, dot).textContent = content;

      a.addEventListener('mouseenter', function (e) { showTooltip(e, content); });
      a.addEventListener('mousemove', function (e) { positionTooltip(e.pageX, e.pageY); });
      a.addEventListener('mouseleave', hideTooltip);
      a.addEventListener('focus', function (e) { showTooltip(e, content); });
      a.addEventListener('blur', hideTooltip);
    });

    legend(box, [
      ['3-check-in moving average', 'legend-swatch-brand'],
      ['Check-in points (click or focus to inspect)', null]
    ]);
  }

  function renderMoodChart(data) {
    var box = document.getElementById('chart-mood');
    if (!box) return;
    if (!data.length) {
      renderEmptyChart(box, 'No mood or sleep datapoints in this timeframe.');
      return;
    }

    var W = 400, H = 224, L = 32, R = 36, T = 14, B = 30;
    var s = svg(box, W, H), n = data.length, X = xs(n, L, W - R);
    var Ym = function (val) { return T + (H - T - B) * (1 - (val - 1) / 4); };
    var Ys = function (val) { return T + (H - T - B) * (1 - Math.min(val, 12) / 12); };

    [1, 2, 3, 4, 5].forEach(function (g) {
      el('line', { x1: L, x2: W - R, y1: Ym(g), y2: Ym(g), stroke: 'var(--line)', 'stroke-dasharray': '3 3' }, s);
      text(s, L - 8, Ym(g) + 4, g, 'end');
    });

    [0, 4, 8, 12].forEach(function (g) {
      text(s, W - R + 8, Ys(g) + 4, g + 'h', 'start');
    });

    var step = labelEvery(n);
    var minGap = Math.max(1, Math.ceil(step * 0.6));
    data.forEach(function (d, i) {
      if ((i % step === 0 && (n - 1 - i) >= minGap) || i === n - 1) {
        text(s, X(i), H - 8, d.date, i === n - 1 && n > 1 ? 'end' : 'middle');
      }
    });

    function drawLine(key, Y, color, dash, suffix) {
      var pts = data.map(function (d, i) { return d[key] == null ? null : { x: X(i), y: Y(d[key]), d: d }; }).filter(Boolean);
      if (!pts.length) return;
      var dStr = pts.map(function (p, i) { return (i ? 'L' : 'M') + p.x + ' ' + p.y; }).join(' ');
      el('path', {
        d: dStr,
        fill: 'none',
        stroke: color,
        'stroke-width': 2.25,
        'stroke-dasharray': dash || '',
        'stroke-linejoin': 'round'
      }, s);

      pts.forEach(function (p) {
        var label = p.d.date + ': ' + (key === 'mood' ? 'Mood ' + p.d.mood + '/5' : 'Sleep ' + p.d.sleep + suffix);
        var pt = el('circle', {
          cx: p.x,
          cy: p.y,
          r: 3.5,
          fill: color,
          stroke: 'var(--surface)',
          'stroke-width': 1.5,
          class: 'chart-dot',
          tabindex: '0',
          role: 'img',
          'aria-label': label
        }, s);
        el('title', {}, pt).textContent = label;
        pt.addEventListener('mouseenter', function (e) { showTooltip(e, label); });
        pt.addEventListener('mousemove', function (e) { positionTooltip(e.pageX, e.pageY); });
        pt.addEventListener('mouseleave', hideTooltip);
        pt.addEventListener('focus', function (e) { showTooltip(e, label); });
        pt.addEventListener('blur', hideTooltip);
      });
    }

    drawLine('mood', Ym, 'var(--protect)', '', '/5');
    drawLine('sleep', Ys, 'var(--slate)', '4 3', 'h');
    legend(box, [
      ['Mood (1–5, left axis)', 'legend-swatch-protect'],
      ['Sleep hours (right axis, dashed)', 'legend-swatch-slate']
    ]);
  }

  function renderTableView(data) {
    var tableBox = document.getElementById('chart-table-view');
    if (!tableBox) return;
    tableBox.textContent = '';

    if (!data.length) {
      renderEmptyChart(tableBox, 'No check-ins recorded in this timeframe.');
      return;
    }

    var wrap = document.createElement('div');
    wrap.className = 'table-responsive';

    var table = document.createElement('table');
    table.className = 'clinical-table';

    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    ['Date', 'Level', 'Mood', 'Sleep', 'Action'].forEach(function (col) {
      var th = document.createElement('th');
      th.textContent = col;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    data.forEach(function (d) {
      var tr = document.createElement('tr');

      var tdDate = document.createElement('td');
      tdDate.textContent = d.date;
      tr.appendChild(tdDate);

      var tdLvl = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = 'badge lvl-' + d.level;
      var lvlLabel = d.level ? (d.level.charAt(0).toUpperCase() + d.level.slice(1)) : '';
      badge.textContent = lvlLabel + ' (' + Math.round(d.risk) + '/100)';
      tdLvl.appendChild(badge);
      tr.appendChild(tdLvl);

      var tdMood = document.createElement('td');
      tdMood.textContent = d.mood + '/5';
      tr.appendChild(tdMood);

      var tdSleep = document.createElement('td');
      tdSleep.textContent = d.sleep != null ? d.sleep + 'h' : '—';
      tr.appendChild(tdSleep);

      var tdAction = document.createElement('td');
      var link = document.createElement('a');
      link.href = '/checkin/' + d.id;
      link.textContent = 'Open entry';
      tdAction.appendChild(link);
      tr.appendChild(tdAction);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    tableBox.appendChild(wrap);
  }

  function updateAllCharts(data) {
    hideTooltip();
    renderRiskChart(data);
    renderMoodChart(data);
    renderTableView(data);
  }

  updateAllCharts(currentData);

  // Time Range Filter Controls (7D, 14D, 30D, All)
  var filterButtons = document.querySelectorAll('.chart-filter-btn');
  filterButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      filterButtons.forEach(function (b) {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      var days = btn.dataset.days;
      if (!days || days === 'all') {
        currentData = rawData.slice();
      } else {
        var num = parseInt(days, 10);
        var cutoff = new Date(Date.now() - num * 24 * 60 * 60 * 1000);
        currentData = rawData.filter(function (d) {
          return new Date(d.iso) >= cutoff;
        });
      }
      updateAllCharts(currentData);
    });
  });

  // Table vs Chart View Toggle
  var viewToggleBtn = document.getElementById('toggle-chart-table-btn');
  var chartBox = document.getElementById('chart-view-container');
  var tableBox = document.getElementById('chart-table-view');

  if (viewToggleBtn && chartBox && tableBox) {
    viewToggleBtn.addEventListener('click', function () {
      var showTable = tableBox.classList.contains('u-display-none');
      tableBox.classList.toggle('u-display-none', !showTable);
      chartBox.classList.toggle('u-display-none', showTable);
      viewToggleBtn.textContent = showTable ? 'View as chart' : 'View as table';
      viewToggleBtn.setAttribute('aria-pressed', showTable ? 'true' : 'false');
    });
  }
})();
