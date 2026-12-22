/**
 * MindGuard Clinical Workstation Client Suite
 * Strictly CSP compliant: zero external CDNs, zero inline styles, 100% native Web APIs.
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function makeSvgIcon(type, size) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size || 14));
    svg.setAttribute('height', String(size || 14));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    function add(tag, attrs) {
      var node = document.createElementNS(SVG_NS, tag);
      for (var k in attrs) node.setAttribute(k, attrs[k]);
      svg.appendChild(node);
    }

    if (type === 'sun') {
      add('circle', { cx: '12', cy: '12', r: '5' });
      add('line', { x1: '12', y1: '1', x2: '12', y2: '3' });
      add('line', { x1: '12', y1: '21', x2: '12', y2: '23' });
      add('line', { x1: '4.22', y1: '4.22', x2: '5.64', y2: '5.64' });
      add('line', { x1: '18.36', y1: '18.36', x2: '19.78', y2: '19.78' });
      add('line', { x1: '1', y1: '12', x2: '3', y2: '12' });
      add('line', { x1: '21', y1: '12', x2: '23', y2: '12' });
      add('line', { x1: '4.22', y1: '19.78', x2: '5.64', y2: '18.36' });
      add('line', { x1: '18.36', y1: '5.64', x2: '19.78', y2: '4.22' });
    } else if (type === 'moon') {
      add('path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' });
    } else if (type === 'monitor') {
      add('rect', { x: '2', y: '3', width: '20', height: '14', rx: '2', ry: '2' });
      add('line', { x1: '8', y1: '21', x2: '16', y2: '21' });
      add('line', { x1: '12', y1: '17', x2: '12', y2: '21' });
    } else if (type === 'check-circle') {
      add('path', { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' });
      add('polyline', { points: '22 4 12 14.01 9 11.01' });
    } else if (type === 'alert-triangle') {
      add('path', { d: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z' });
      add('line', { x1: '12', y1: '9', x2: '12', y2: '13' });
      add('line', { x1: '12', y1: '17', x2: '12.01', y2: '17' });
    } else if (type === 'alert-circle') {
      add('circle', { cx: '12', cy: '12', r: '10' });
      add('line', { x1: '12', y1: '8', x2: '12', y2: '12' });
      add('line', { x1: '12', y1: '16', x2: '12.01', y2: '16' });
    } else {
      add('circle', { cx: '12', cy: '12', r: '10' });
      add('line', { x1: '12', y1: '16', x2: '12', y2: '12' });
      add('line', { x1: '12', y1: '8', x2: '12.01', y2: '8' });
    }
    return svg;
  }

  // ------------------------------------------------------------- 1. Form Helpers & Sliders
  var checkinText = document.getElementById('checkin-text');
  var charCount = document.getElementById('char-count');
  var charStatusHint = document.getElementById('char-status-hint');
  if (checkinText && charCount) {
    var minChars = parseInt(checkinText.dataset.minChars || '20', 10);
    var updateCount = function () {
      var len = checkinText.value.length;
      charCount.textContent = len;
      if (charStatusHint) {
        if (len === 0) {
          charStatusHint.textContent = 'Minimum ' + minChars + ' characters. A few honest sentences give clearer feedback.';
          charStatusHint.className = 'form-hint';
        } else if (len < minChars) {
          charStatusHint.textContent = (minChars - len) + ' more characters needed before saving.';
          charStatusHint.className = 'form-hint';
        } else {
          charStatusHint.textContent = 'Ready to save (' + len + ' characters).';
          charStatusHint.className = 'form-hint u-text-low';
        }
      }
    };
    checkinText.addEventListener('input', updateCount);
    updateCount();
  }

  // Confirmation dialogs for sensitive actions (e.g. account deletion)
  document.querySelectorAll('form[data-confirm]').forEach(function (formEl) {
    formEl.addEventListener('submit', function (e) {
      if (!window.confirm(formEl.dataset.confirm)) {
        e.preventDefault();
      }
    });
  });

  // Check-in submission loading state
  var checkinForm = document.getElementById('checkin-form');
  if (checkinForm) {
    var submitBtn = checkinForm.querySelector('button[type=submit]');
    var defaultBtnNodes = submitBtn
      ? Array.prototype.map.call(submitBtn.childNodes, function (n) { return n.cloneNode(true); })
      : null;

    checkinForm.addEventListener('submit', function () {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '';
        var dot = document.createElement('span');
        dot.className = 'spinner-dot';
        dot.setAttribute('aria-hidden', 'true');
        submitBtn.appendChild(dot);
        submitBtn.appendChild(document.createTextNode(' Analyzing check-in…'));
      }
    });

    window.addEventListener('pageshow', function (e) {
      if (e.persisted && submitBtn && submitBtn.disabled && defaultBtnNodes) {
        submitBtn.disabled = false;
        submitBtn.textContent = '';
        defaultBtnNodes.forEach(function (node) {
          submitBtn.appendChild(node.cloneNode(true));
        });
      }
    });
  }

  // Live Slider Value Readouts
  document.querySelectorAll('.form-range').forEach(function (slider) {
    var readout = document.getElementById(slider.id + '-val');
    if (readout) {
      var updateReadout = function () {
        var unit = slider.dataset.unit || '';
        readout.textContent = slider.value + unit;
      };
      slider.addEventListener('input', updateReadout);
      updateReadout();
    }
  });

  // Password visibility toggles (WCAG Accessible Auth)
  document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.dataset.togglePassword);
      if (!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });

  // ------------------------------------------------------------- 2. Theme Manager (Light default / Dark / System)
  var themeToggleBtn = document.getElementById('theme-toggle-btn');
  var themeLabel = document.getElementById('theme-label');
  var themeIconWrap = document.getElementById('theme-icon-wrap');

  function getStoredTheme() {
    try {
      return localStorage.getItem('mindguard_theme') || sessionStorage.getItem('mindguard_theme') || 'light';
    } catch (e) {
      return 'light';
    }
  }

  function saveTheme(theme) {
    try { localStorage.setItem('mindguard_theme', theme); } catch (e) {}
    try { sessionStorage.setItem('mindguard_theme', theme); } catch (e) {}
  }

  function getSystemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme(theme, shouldSave) {
    var resolved = theme === 'system' ? getSystemTheme() : theme;
    document.documentElement.setAttribute('data-theme', resolved);
    if (themeLabel) {
      themeLabel.textContent = theme.charAt(0).toUpperCase() + theme.slice(1);
    }
    if (themeIconWrap) {
      themeIconWrap.textContent = '';
      var iconName = theme === 'system' ? 'monitor' : (resolved === 'dark' ? 'moon' : 'sun');
      themeIconWrap.appendChild(makeSvgIcon(iconName, 14));
    }
    if (themeToggleBtn) {
      themeToggleBtn.setAttribute('aria-pressed', resolved !== 'light' ? 'true' : 'false');
    }
    if (shouldSave) saveTheme(theme);
    window.dispatchEvent(new CustomEvent('mindguard:themechange', { detail: { theme: resolved } }));
  }

  applyTheme(getStoredTheme(), false);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', function () {
      var current = getStoredTheme();
      var nextTheme = current === 'light' ? 'dark' : (current === 'dark' ? 'system' : 'light');
      applyTheme(nextTheme, true);
    });
  }

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
      if (getStoredTheme() === 'system') {
        applyTheme('system', false);
      }
    });
  }

  // ------------------------------------------------------------- 3. Mobile Navigation Drawers (Workstation & Public)
  var sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
  var appSidebar = document.getElementById('app-sidebar');
  var sidebarBackdrop = document.getElementById('sidebar-backdrop');

  function toggleSidebar(open) {
    if (!appSidebar) return;
    var isOpen = open !== undefined ? open : !appSidebar.classList.contains('drawer-open');
    appSidebar.classList.toggle('drawer-open', isOpen);
    if (sidebarBackdrop) sidebarBackdrop.classList.toggle('active', isOpen);
    if (sidebarToggleBtn) sidebarToggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }

  if (sidebarToggleBtn) {
    sidebarToggleBtn.addEventListener('click', function () {
      toggleSidebar();
    });
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', function () {
      toggleSidebar(false);
    });
  }

  var publicMenuToggle = document.getElementById('public-menu-toggle');
  var publicMobileDrawer = document.getElementById('public-mobile-drawer');

  function togglePublicDrawer(open) {
    if (!publicMobileDrawer || !publicMenuToggle) return;
    var isOpen = open !== undefined ? open : !publicMobileDrawer.classList.contains('open');
    publicMobileDrawer.classList.toggle('open', isOpen);
    publicMenuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }

  if (publicMenuToggle && publicMobileDrawer) {
    publicMenuToggle.addEventListener('click', function () {
      togglePublicDrawer();
    });

    document.addEventListener('click', function (e) {
      if (!publicMobileDrawer.classList.contains('open')) return;
      if (!publicMobileDrawer.contains(e.target) && !publicMenuToggle.contains(e.target)) {
        togglePublicDrawer(false);
      }
    });
  }

  window.addEventListener('resize', function () {
    if (window.innerWidth > 1024) {
      toggleSidebar(false);
      togglePublicDrawer(false);
    }
  });

  // ------------------------------------------------------------- 4. Session Workstation Timer
  var sessionTimeDisplay = document.getElementById('session-time');
  if (sessionTimeDisplay) {
    var sessionEndsAt = Date.now() + 15 * 60 * 1000;
    var sessionInterval = null;
    function updateSessionTimer() {
      var remainingSecs = Math.max(0, Math.ceil((sessionEndsAt - Date.now()) / 1000));
      if (remainingSecs <= 0) {
        if (sessionInterval) clearInterval(sessionInterval);
        sessionTimeDisplay.textContent = 'Expired';
        return;
      }
      var mins = Math.floor(remainingSecs / 60);
      var secs = remainingSecs % 60;
      sessionTimeDisplay.textContent = (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs;
    }
    sessionInterval = setInterval(updateSessionTimer, 1000);
  }

  // ------------------------------------------------------------- 5. Stealth Privacy Veil (Esc hotkey)
  var previousActiveElement = null;

  function toggleStealth() {
    var overlay = document.getElementById('stealth-overlay');
    if (!overlay) return;

    var isActive = overlay.classList.contains('is-open');

    if (isActive) {
      overlay.classList.remove('is-open');
      overlay.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('stealth-active');
      if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
        previousActiveElement.focus();
      }
    } else {
      previousActiveElement = document.activeElement;
      overlay.classList.add('is-open');
      overlay.setAttribute('aria-hidden', 'false');
      overlay.scrollTop = 0;
      document.body.classList.add('stealth-active');
      var exitBtn = document.getElementById('stealth-exit-btn');
      if (exitBtn) exitBtn.focus();
    }
  }

  window.toggleStealth = toggleStealth;

  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!target || !target.closest) return;
    if (target.closest('#stealth-toggle-btn') || target.closest('#stealth-exit-btn')) {
      e.preventDefault();
      toggleStealth();
    }
  });

  window.addEventListener('keydown', function (e) {
    var isEsc = e.key === 'Escape' || e.key === 'Esc' || e.code === 'Escape' || e.keyCode === 27;
    var overlay = document.getElementById('stealth-overlay');
    var isOpen = overlay && overlay.classList.contains('is-open');

    if (isOpen) {
      if (isEsc) {
        e.preventDefault();
        toggleStealth();
        return;
      }
      if (e.key === 'Tab') {
        var focusable = overlay.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        var focusableArr = Array.prototype.slice.call(focusable, 0);
        if (focusableArr.length) {
          var idx = focusableArr.indexOf(document.activeElement);
          if (e.shiftKey) {
            if (idx <= 0) {
              e.preventDefault();
              focusableArr[focusableArr.length - 1].focus();
            }
          } else if (idx >= focusableArr.length - 1 || idx === -1) {
            e.preventDefault();
            focusableArr[0].focus();
          }
        }
      }
      return;
    }

    if (isEsc) {
      if (appSidebar && appSidebar.classList.contains('drawer-open')) {
        e.preventDefault();
        toggleSidebar(false);
        if (sidebarToggleBtn) sidebarToggleBtn.focus();
        return;
      }
      if (publicMobileDrawer && publicMobileDrawer.classList.contains('open')) {
        e.preventDefault();
        togglePublicDrawer(false);
        if (publicMenuToggle) publicMenuToggle.focus();
        return;
      }
      var chartTooltip = document.getElementById('chart-tooltip');
      if (chartTooltip && chartTooltip.style.display === 'block') {
        return;
      }
      if (overlay) {
        e.preventDefault();
        toggleStealth();
      }
    }
  }, true);

  // ------------------------------------------------------------- 6. Live Text Telemetry & Crisis Watcher
  var checkinTextarea = document.getElementById('checkin-text');
  var telemetryBox = document.getElementById('live-telemetry');
  if (checkinTextarea && telemetryBox) {
    var distressKeywords = ['tired', 'exhausted', 'hopeless', 'lonely', 'anxious', 'fail', 'deadline', 'depressed', 'cry', 'overwhelmed', 'sad', 'guilty', 'struggling', 'worthless'];
    var protectKeywords = ['hope', 'better', 'walk', 'friend', 'friends', 'gym', 'sleep', 'rest', 'love', 'grateful', 'proud', 'cope', 'coping', 'family', 'sunshine', 'music'];
    var crisisPatterns = [
      /\bkill (my ?self|myself)\b/i,
      /\bsuicid(e|al)\b/i,
      /\bend (my|this) life\b/i,
      /\bend it all\b/i,
      /\bwant(ed)? to die\b/i,
      /\bwish i (was|were) dead\b/i,
      /\bbetter off (dead|without me)\b/i,
      /\bno reason to (live|go on)\b/i,
      /\bdon'?t want to (live|be here|exist)\b/i,
      /\b(hurt|harm|cut) (my ?self|myself)\b/i,
      /\bself[- ]?harm\b/i,
      /\btake my (own )?life\b/i,
      /\bcan'?t go on\b/i
    ];

    function wordMatch(text, word) {
      return new RegExp('\\b' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(text);
    }

    var valRect = document.getElementById('live-valence-rect');
    var valLabel = document.getElementById('live-valence-label');
    var liveKeywords = document.getElementById('live-keywords');
    var liveCrisisWarn = document.getElementById('live-crisis-warning');

    function updateLiveTelemetry() {
      var rawTxt = checkinTextarea.value.replace(/’/g, "'");
      var txt = rawTxt.toLowerCase();
      if (!txt.trim()) {
        telemetryBox.classList.add('u-display-none');
        if (liveCrisisWarn) liveCrisisWarn.classList.add('u-display-none');
        return;
      }
      telemetryBox.classList.remove('u-display-none');

      var hasCrisis = crisisPatterns.some(function (pat) { return pat.test(txt); });
      if (liveCrisisWarn) {
        liveCrisisWarn.classList.toggle('u-display-none', !hasCrisis);
      }

      var distressScore = 0;
      var protectScore = 0;
      var distressTerms = [];
      var protectTerms = [];

      distressKeywords.forEach(function (w) {
        if (wordMatch(txt, w)) {
          distressScore++;
          distressTerms.push({ w: w, type: 'distress' });
        }
      });
      protectKeywords.forEach(function (w) {
        if (wordMatch(txt, w)) {
          protectScore++;
          protectTerms.push({ w: w, type: 'protect' });
        }
      });

      var foundTerms = distressTerms.slice(0, 3).concat(protectTerms.slice(0, 3));
      if (foundTerms.length < 6) {
        foundTerms = foundTerms
          .concat(distressTerms.slice(3))
          .concat(protectTerms.slice(3))
          .slice(0, 6);
      }

      var total = distressScore + protectScore;
      var positivePct = total === 0 ? 50 : Math.round((protectScore / total) * 100);

      if (valRect) {
        valRect.setAttribute('width', String(positivePct));
        valRect.setAttribute('class', 'bar-svg-fill ' + (total === 0 ? 'bar-tone-brand' : (positivePct < 40 ? 'bar-tone-high' : (positivePct > 60 ? 'bar-tone-low' : 'bar-tone-moderate'))));
      }
      if (valLabel) {
        if (total === 0) {
          valLabel.textContent = 'Balanced tone';
        } else if (positivePct < 40) {
          valLabel.textContent = 'Heavy or tiring words noticed (' + (100 - positivePct) + '%)';
        } else if (positivePct > 60) {
          valLabel.textContent = 'Steadying words noticed (' + positivePct + '%)';
        } else {
          valLabel.textContent = 'Mixed emotional tone (' + positivePct + '% steady)';
        }
      }

      if (liveKeywords) {
        liveKeywords.textContent = '';
        foundTerms.forEach(function (item) {
          var span = document.createElement('span');
          span.className = 'live-chip ' + (item.type === 'distress' ? 'live-distress' : 'live-protect');
          span.textContent = item.w;
          liveKeywords.appendChild(span);
        });
      }
    }

    checkinTextarea.addEventListener('input', updateLiveTelemetry);
    if (checkinTextarea.value.trim()) {
      updateLiveTelemetry();
    }

    document.querySelectorAll('.prompt-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var promptText = chip.dataset.prompt;
        if (!promptText) return;
        if (checkinTextarea.value.trim().length > 0) {
          checkinTextarea.value += '\n\n' + promptText + ' ';
        } else {
          checkinTextarea.value = promptText + ' ';
        }
        checkinTextarea.focus();
        checkinTextarea.dispatchEvent(new Event('input'));
      });
    });
  }

  // ------------------------------------------------------------- 7. Audio Engine (Zero dependencies, Muted by default)
  var AudioEngine = (function () {
    var ctx = null;
    var isMuted = true;

    function scheduleTone(ac, freq, type) {
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq || 528, ac.currentTime);
      gain.gain.setValueAtTime(0.0001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.10, ac.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 1.2);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + 1.3);
    }

    return {
      playChime: function (freq, type) {
        if (isMuted) return;
        try {
          if (!ctx && (window.AudioContext || window.webkitAudioContext)) {
            ctx = new (window.AudioContext || window.webkitAudioContext)();
          }
          if (!ctx) return;
          if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            var res = ctx.resume();
            if (res && typeof res.then === 'function') {
              res.then(function () { if (!isMuted) scheduleTone(ctx, freq, type); }).catch(function () {});
              return;
            }
          }
          scheduleTone(ctx, freq, type);
        } catch (e) {}
      },
      toggleMute: function () {
        isMuted = !isMuted;
        return isMuted;
      }
    };
  })();

  // ------------------------------------------------------------- 8. Breathing Sanctuary (Smooth 2D Clinical Pacer)
  var breathContainer = document.getElementById('breathing-sanctuary');
  if (breathContainer) {
    var breathModes = {
      box: { name: 'Box breathing (4-4-4-4)', inhale: 4, hold1: 4, exhale: 4, hold2: 4 },
      relax: { name: 'Relax 4-7-8', inhale: 4, hold1: 7, exhale: 8, hold2: 0 },
      balance: { name: 'Calm balance (5-5)', inhale: 5, hold1: 0, exhale: 5, hold2: 0 }
    };

    var currentMode = 'box';
    var isRunning = false;
    var rafId = null;
    var breathPhaseIndex = 0;
    var phaseStartTime = Date.now();
    var elapsedBeforePause = 0;
    var breathCyclesDone = 0;
    var lastVisualProgress = 0.28;
    var lastPhaseProgress = 0;

    var breathStateText = document.getElementById('breath-state-text');
    var breathCountdown = document.getElementById('breath-countdown');
    var cycleCounter = document.getElementById('breath-cycle-count');
    var breathCanvas = document.getElementById('breathing-sphere-canvas');
    var bCtx = breathCanvas ? breathCanvas.getContext('2d') : null;
    var startBtn = document.getElementById('breath-start-btn');
    var resetBtn = document.getElementById('breath-reset-btn');
    var muteBtn = document.getElementById('breath-mute-btn');

    function getPhaseSequence() {
      var m = breathModes[currentMode];
      var seq = [{ name: 'Inhale slowly', duration: m.inhale, targetScale: 1.0 }];
      if (m.hold1 > 0) seq.push({ name: 'Hold breath', duration: m.hold1, targetScale: 1.0 });
      seq.push({ name: 'Exhale gently', duration: m.exhale, targetScale: 0.0 });
      if (m.hold2 > 0) seq.push({ name: 'Rest & pause', duration: m.hold2, targetScale: 0.0 });
      return seq;
    }

    var breathPalette = { brand: '#A94B2B', line: '#E4E0D5', brandLight: '#F9EDE8' };

    function refreshBreathPalette() {
      var styles = getComputedStyle(document.documentElement);
      breathPalette.brand = styles.getPropertyValue('--brand').trim() || '#A94B2B';
      breathPalette.line = styles.getPropertyValue('--line').trim() || '#E4E0D5';
      breathPalette.brandLight = styles.getPropertyValue('--brand-light').trim() || '#F9EDE8';
    }

    function drawBreathingCircle(progress, phaseFrac) {
      if (!bCtx || !breathCanvas) return;
      lastVisualProgress = progress;
      lastPhaseProgress = phaseFrac || 0;

      var rect = breathCanvas.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      var w = rect.width || 260;
      var h = rect.height || 260;
      var targetW = Math.round(w * dpr);
      var targetH = Math.round(h * dpr);
      if (breathCanvas.width !== targetW || breathCanvas.height !== targetH) {
        breathCanvas.width = targetW;
        breathCanvas.height = targetH;
      }
      if (typeof bCtx.setTransform === 'function') {
        bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        bCtx.scale(dpr, dpr);
      }
      bCtx.clearRect(0, 0, w, h);

      var cx = w / 2;
      var cy = h / 2;
      var outerR = Math.min(w, h) * 0.44;
      var minR = Math.min(w, h) * 0.25;
      var r = minR + (progress * (outerR - minR));

      // Outer guideline track
      bCtx.beginPath();
      bCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
      bCtx.strokeStyle = breathPalette.line;
      bCtx.lineWidth = 2;
      bCtx.stroke();

      // Phase progress arc
      if (lastPhaseProgress > 0) {
        bCtx.beginPath();
        bCtx.arc(cx, cy, outerR, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * lastPhaseProgress));
        bCtx.strokeStyle = breathPalette.brand;
        bCtx.lineWidth = 3;
        bCtx.lineCap = 'round';
        bCtx.stroke();
      }

      // Main breathing disk
      bCtx.beginPath();
      bCtx.arc(cx, cy, r, 0, Math.PI * 2);
      bCtx.fillStyle = breathPalette.brandLight;
      bCtx.fill();
      bCtx.strokeStyle = breathPalette.brand;
      bCtx.lineWidth = 2;
      bCtx.stroke();
    }

    if (breathCanvas) {
      refreshBreathPalette();
      drawBreathingCircle(0.28, 0);
      window.addEventListener('resize', function () {
        drawBreathingCircle(lastVisualProgress, lastPhaseProgress);
      });
      window.addEventListener('mindguard:themechange', function () {
        refreshBreathPalette();
        drawBreathingCircle(lastVisualProgress, lastPhaseProgress);
      });
    }

    function stepBreathing() {
      if (!isRunning) return;
      var seq = getPhaseSequence();
      var currentPhase = seq[breathPhaseIndex];
      var now = Date.now();
      var phaseElapsedMs = now - phaseStartTime;
      var changedPhase = false;
      var loops = 0;

      while (phaseElapsedMs >= currentPhase.duration * 1000 && loops < 100) {
        phaseElapsedMs -= currentPhase.duration * 1000;
        breathPhaseIndex = (breathPhaseIndex + 1) % seq.length;
        currentPhase = seq[breathPhaseIndex];
        if (breathPhaseIndex === 0) {
          breathCyclesDone++;
          if (cycleCounter) cycleCounter.textContent = breathCyclesDone;
        }
        changedPhase = true;
        loops++;
      }
      if (loops >= 100) phaseElapsedMs = 0;
      phaseStartTime = now - phaseElapsedMs;

      if (changedPhase) {
        AudioEngine.playChime(breathPhaseIndex === 0 ? 528 : (currentPhase.targetScale === 0 ? 396 : 432));
      }

      var currentPhaseTime = phaseElapsedMs / 1000;

      var remaining = Math.max(1, Math.ceil(currentPhase.duration - currentPhaseTime));
      var progressFraction = Math.min(1, currentPhaseTime / currentPhase.duration);

      var visualProgress = 0;
      if (currentPhase.name.indexOf('Inhale') !== -1) {
        visualProgress = 0.5 - 0.5 * Math.cos(Math.PI * progressFraction);
      } else if (currentPhase.name.indexOf('Exhale') !== -1) {
        visualProgress = 0.5 + 0.5 * Math.cos(Math.PI * progressFraction);
      } else {
        visualProgress = currentPhase.targetScale;
      }

      if (breathStateText) breathStateText.textContent = currentPhase.name;
      if (breathCountdown) breathCountdown.textContent = remaining + 's';
      drawBreathingCircle(visualProgress, progressFraction);

      rafId = window.requestAnimationFrame(stepBreathing);
    }

    function resetBreathing() {
      isRunning = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      breathPhaseIndex = 0;
      elapsedBeforePause = 0;
      breathCyclesDone = 0;
      if (cycleCounter) cycleCounter.textContent = '0';
      if (startBtn) {
        startBtn.textContent = 'Begin session';
        startBtn.classList.add('btn-primary');
        startBtn.classList.remove('btn-secondary');
      }
      if (breathStateText) breathStateText.textContent = 'Ready';
      if (breathCountdown) breathCountdown.textContent = breathModes[currentMode].inhale + 's';
      drawBreathingCircle(0.28, 0);
    }

    if (startBtn) {
      startBtn.addEventListener('click', function () {
        if (!isRunning) {
          isRunning = true;
          startBtn.textContent = 'Pause session';
          startBtn.classList.remove('btn-primary');
          startBtn.classList.add('btn-secondary');
          if (elapsedBeforePause === 0 && breathPhaseIndex === 0) {
            AudioEngine.playChime(528);
          }
          phaseStartTime = Date.now() - elapsedBeforePause;
          rafId = window.requestAnimationFrame(stepBreathing);
        } else {
          isRunning = false;
          elapsedBeforePause = Date.now() - phaseStartTime;
          startBtn.textContent = 'Resume session';
          startBtn.classList.add('btn-primary');
          startBtn.classList.remove('btn-secondary');
          if (rafId) window.cancelAnimationFrame(rafId);
        }
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', resetBreathing);
    }

    if (muteBtn) {
      muteBtn.addEventListener('click', function () {
        var muted = AudioEngine.toggleMute();
        muteBtn.textContent = muted ? 'Chimes off' : 'Chimes on';
        muteBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
      });
    }

    document.querySelectorAll('.breath-mode-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.breath-mode-btn').forEach(function (b) {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
        currentMode = btn.dataset.mode || 'box';
        resetBreathing();
      });
    });

    // 5-4-3-2-1 Sensory grounding checklist
    var groundCheckboxes = document.querySelectorAll('.ground-checkbox');
    var groundProgress = document.getElementById('ground-progress-count');
    function updateGroundingProgress() {
      var done = 0;
      groundCheckboxes.forEach(function (cb) {
        if (cb.checked) done++;
      });
      if (groundProgress) groundProgress.textContent = done + ' / ' + groundCheckboxes.length;
    }

    groundCheckboxes.forEach(function (cb) {
      cb.addEventListener('change', function () {
        var item = cb.closest('.ground-item');
        if (item) item.classList.toggle('completed', cb.checked);
        updateGroundingProgress();
      });
    });
  }

  // ------------------------------------------------------------- 9. CBT Thought Studio Logic
  var cbtStudio = document.getElementById('cbt-studio');
  if (cbtStudio) {
    var cbtThoughtInput = document.getElementById('cbt-thought-input');
    var cbtStep1Error = document.getElementById('cbt-step1-error');
    var cbtStepper = document.getElementById('cbt-stepper');
    var cbtStep1 = document.getElementById('cbt-step-1');
    var cbtStep2 = document.getElementById('cbt-step-2');
    var cbtStep3 = document.getElementById('cbt-step-3');
    var cbtResultCard = document.getElementById('cbt-result-card');

    [cbtStep1, cbtStep2, cbtStep3, cbtResultCard].forEach(function (panel) {
      if (panel) panel.setAttribute('tabindex', '-1');
    });

    function setCbtStep(activeIndex, panelToShow) {
      [cbtStep1, cbtStep2, cbtStep3, cbtResultCard].forEach(function (p) {
        if (p) p.classList.toggle('u-display-none', p !== panelToShow);
      });
      if (cbtStepper) {
        cbtStepper.querySelectorAll('.step-item').forEach(function (st) {
          var idx = parseInt(st.dataset.stepIndex || '0', 10);
          st.classList.toggle('active', idx === activeIndex);
          st.classList.toggle('completed', idx < activeIndex);
        });
      }
      if (panelToShow) {
        panelToShow.focus();
        var prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        panelToShow.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'nearest' });
      }
    }

    var selectedDistortions = [];
    document.querySelectorAll('.distortion-card').forEach(function (card) {
      card.addEventListener('click', function () {
        var isSelected = !card.classList.contains('selected');
        card.classList.toggle('selected', isSelected);
        card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        var dName = card.dataset.distortion;
        var idx = selectedDistortions.indexOf(dName);
        if (isSelected && idx === -1) {
          selectedDistortions.push(dName);
        } else if (!isSelected && idx !== -1) {
          selectedDistortions.splice(idx, 1);
        }
      });
    });

    var toStep2Btn = document.getElementById('cbt-to-step-2');
    var backTo1Btn = document.getElementById('cbt-back-to-1');
    var toStep3Btn = document.getElementById('cbt-to-step-3');
    var backTo2Btn = document.getElementById('cbt-back-to-2');
    var generateReframingBtn = document.getElementById('cbt-generate-reframing');

    if (cbtThoughtInput && cbtStep1Error) {
      cbtThoughtInput.addEventListener('input', function () {
        if (cbtThoughtInput.value.trim()) {
          cbtStep1Error.classList.add('u-display-none');
        }
      });
    }

    if (toStep2Btn && cbtThoughtInput) {
      toStep2Btn.addEventListener('click', function () {
        if (!cbtThoughtInput.value.trim()) {
          if (cbtStep1Error) cbtStep1Error.classList.remove('u-display-none');
          cbtThoughtInput.focus();
          return;
        }
        setCbtStep(1, cbtStep2);
      });
    }

    if (backTo1Btn) {
      backTo1Btn.addEventListener('click', function () { setCbtStep(0, cbtStep1); });
    }

    if (toStep3Btn) {
      toStep3Btn.addEventListener('click', function () { setCbtStep(2, cbtStep3); });
    }

    if (backTo2Btn) {
      backTo2Btn.addEventListener('click', function () { setCbtStep(1, cbtStep2); });
    }

    if (generateReframingBtn) {
      generateReframingBtn.addEventListener('click', function () {
        var original = cbtThoughtInput.value.trim();
        var evidenceAgainst = (document.getElementById('cbt-ev-against') || {}).value || '';
        var perspective = (document.getElementById('cbt-perspective') || {}).value || '';

        var resOriginal = document.getElementById('cbt-res-original');
        var resDistortions = document.getElementById('cbt-res-distortions');
        var resReframed = document.getElementById('cbt-res-reframed');

        if (resOriginal) resOriginal.textContent = '“' + original + '”';
        if (resDistortions) {
          resDistortions.textContent = '';
          (selectedDistortions.length ? selectedDistortions : ['Catastrophizing']).forEach(function (d) {
            var chip = document.createElement('span');
            chip.className = 'chip';
            chip.textContent = d;
            resDistortions.appendChild(chip);
          });
        }

        if (resReframed) {
          var reframedText = perspective.trim() ? perspective.trim() :
            ('Although this feeling is challenging, counter-evidence (' +
              (evidenceAgainst.trim() ? evidenceAgainst.trim() : 'I have navigated similar situations before') +
              ') shows that this moment does not define my capability.');
          resReframed.textContent = reframedText;
        }

        setCbtStep(3, cbtResultCard);
      });
    }

    var cbtRestartBtn = document.getElementById('cbt-restart-btn');
    if (cbtRestartBtn) {
      cbtRestartBtn.addEventListener('click', function () {
        cbtThoughtInput.value = '';
        var evFor = document.getElementById('cbt-ev-for');
        var evAgainst = document.getElementById('cbt-ev-against');
        var persp = document.getElementById('cbt-perspective');
        if (evFor) evFor.value = '';
        if (evAgainst) evAgainst.value = '';
        if (persp) persp.value = '';
        selectedDistortions = [];
        document.querySelectorAll('.distortion-card').forEach(function (c) {
          c.classList.remove('selected');
          c.setAttribute('aria-pressed', 'false');
        });
        setCbtStep(0, cbtStep1);
      });
    }
  }

  // ------------------------------------------------------------- 10. Printable Clinical Brief
  var printBtn = document.getElementById('generate-clinical-report-btn');
  if (printBtn) {
    printBtn.addEventListener('click', function () {
      window.print();
    });
  }

  // ------------------------------------------------------------- 11. "What-If" Sensitivity Simulator
  var whatIfMood = document.getElementById('whatif-mood');
  var whatIfSleep = document.getElementById('whatif-sleep');
  var whatIfScoreDisplay = document.getElementById('whatif-score-display');
  var whatIfDeltaDisplay = document.getElementById('whatif-delta-display');

  if (whatIfMood && whatIfSleep && whatIfScoreDisplay) {
    var baseScore = parseFloat(whatIfScoreDisplay.dataset.baseScore || 50);
    var baseMood = parseInt(whatIfMood.dataset.baseMood || 3, 10);
    var baseSleep = parseFloat(whatIfSleep.dataset.baseSleep || 7);

    function whatIfSleepPenalty(hours) {
      if (isNaN(hours)) return 0;
      if (hours < 7) return Math.min(1.0, (7 - hours) / 4);
      if (hours > 9) return Math.min(1.0, (hours - 9) / 4);
      return 0.0;
    }

    function updateSimulation() {
      var simMood = parseInt(whatIfMood.value, 10);
      var simSleep = parseFloat(whatIfSleep.value);

      // Match src/services/risk.js fusion weights: mood 15% (3.75 pts/step), sleep 5% (up to 5 pts)
      var moodDiff = (baseMood - simMood) * 3.75;
      var sleepDiff = (whatIfSleepPenalty(simSleep) - whatIfSleepPenalty(baseSleep)) * 5.0;

      var predicted = Math.max(0, Math.min(100, Math.round(baseScore + moodDiff + sleepDiff)));
      var diff = predicted - Math.round(baseScore);

      whatIfScoreDisplay.textContent = predicted;
      if (whatIfDeltaDisplay) {
        if (diff > 0) {
          whatIfDeltaDisplay.textContent = '(+' + diff + ' pts higher)';
          whatIfDeltaDisplay.className = 'sim-delta t-worsening';
        } else if (diff < 0) {
          whatIfDeltaDisplay.textContent = '(' + diff + ' pts lower)';
          whatIfDeltaDisplay.className = 'sim-delta t-improving';
        } else {
          whatIfDeltaDisplay.textContent = '(baseline)';
          whatIfDeltaDisplay.className = 'sim-delta u-text-muted';
        }
      }
      whatIfMood.setAttribute('aria-valuenow', simMood);
      whatIfSleep.setAttribute('aria-valuenow', simSleep);
    }

    whatIfMood.addEventListener('input', updateSimulation);
    whatIfSleep.addEventListener('input', updateSimulation);
  }

  // ------------------------------------------------------------- 12. Landing Page Live Multimodal Simulator
  var landDistress = document.getElementById('landing-sim-distress');
  var landSleep = document.getElementById('landing-sim-sleep');
  var landDistressReadout = document.getElementById('landing-sim-distress-readout');
  var landSleepReadout = document.getElementById('landing-sim-sleep-readout');
  var landScore = document.getElementById('landing-sim-score');
  var landArc = document.getElementById('landing-sim-arc');
  var landBadge = document.getElementById('landing-sim-badge');
  var landSummary = document.getElementById('landing-sim-summary');

  if (landDistress && landSleep && landScore) {
    var ARC_CIRC = 377; // 2 * PI * 60

    function updateLandingSimulator() {
      var distressVal = parseInt(landDistress.value, 10);
      var sleepVal = parseFloat(landSleep.value);

      if (landDistressReadout) landDistressReadout.textContent = distressVal + ' / 5';
      if (landSleepReadout) landSleepReadout.textContent = sleepVal + ' hrs';

      var sleepDeprivation = Math.max(0, 7.5 - sleepVal);
      var calculated = Math.round(18 + ((distressVal - 1) * 13) + (sleepDeprivation * 6.2));
      calculated = Math.max(8, Math.min(95, calculated));

      landScore.textContent = calculated;

      var level = 'low';
      var iconType = 'check-circle';
      var levelLabel = 'Steady';
      var summaryMsg = 'Your sleep and stress look relatively balanced right now.';

      if (calculated >= 75) {
        level = 'high';
        iconType = 'alert-circle';
        levelLabel = 'Heavy strain';
        summaryMsg = 'A very heavy load right now — reaching out for extra support is worth it.';
      } else if (calculated >= 55) {
        level = 'elevated';
        iconType = 'alert-triangle';
        levelLabel = 'Elevated strain';
        summaryMsg = 'Strain is running high — taking a pause or checking in with someone may help.';
      } else if (calculated >= 30) {
        level = 'moderate';
        iconType = 'info';
        levelLabel = 'Noticeable load';
        summaryMsg = 'Carrying a noticeable load — rest and pacing can help.';
      }

      if (landArc) {
        var offset = ARC_CIRC * (1 - calculated / 100);
        landArc.setAttribute('stroke-dashoffset', offset.toFixed(1));
        landArc.setAttribute('class', 'sim-gauge-arc lvl-' + level);
      }

      if (landBadge) {
        landBadge.textContent = '';
        var badge = document.createElement('span');
        badge.className = 'badge lvl-' + level;
        badge.appendChild(makeSvgIcon(iconType, 14));
        var txt = document.createElement('span');
        txt.textContent = levelLabel;
        badge.appendChild(txt);
        landBadge.appendChild(badge);
      }

      if (landSummary) {
        landSummary.textContent = summaryMsg;
      }
    }

    updateLandingSimulator();
    landDistress.addEventListener('input', updateLandingSimulator);
    landSleep.addEventListener('input', updateLandingSimulator);
  }
})();
