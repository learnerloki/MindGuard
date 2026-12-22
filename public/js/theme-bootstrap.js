/**
 * Synchronous pre-paint theme initializer (CSP 'self' compliant).
 * Prevents light-to-dark flash (FOUC) when Dark or System theme is stored.
 */
(function () {
  'use strict';
  var pref = 'light';
  try {
    pref = localStorage.getItem('mindguard_theme') || sessionStorage.getItem('mindguard_theme') || 'light';
  } catch (e) {}
  var resolved = pref === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : pref;
  if (resolved !== 'light' && resolved !== 'dark') resolved = 'light';
  document.documentElement.setAttribute('data-theme', resolved);
})();
