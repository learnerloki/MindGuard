/**
 * Static & general pages routes: landing, model card, resources, privacy, sanctuary, CBT.
 */
const express = require('express');
const router = express.Router();
const pipeline = require('../services/analysis-pipeline.service');
const { WEIGHTS } = require('../services/risk-fusion.service');

router.get('/', (req, res) => {
  res.render('landing-home.view.html');
});

router.get('/resources', (req, res) => {
  res.render('crisis-helplines.view.html');
});

router.get('/model', (req, res) => {
  const m = pipeline.getModel();
  res.render('model-transparency.view.html', { m, weights: WEIGHTS });
});

router.get('/privacy', (req, res) => {
  res.render('privacy-policy.view.html');
});

router.get('/breathing', (req, res) => {
  res.render('breathing-sanctuary.view.html');
});

router.get('/cbt', (req, res) => {
  res.render('thought-studio.view.html');
});

if (process.env.NODE_ENV !== 'production') {
  router.get('/styleguide', (req, res) => {
    res.render('design-styleguide.view.html');
  });
}

module.exports = router;
