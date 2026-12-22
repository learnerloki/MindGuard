/**
 * Demo data generator for immediate exploration.
 */
const db = require('../sqlite-database');
const { emailFingerprint, encryptText, hashPassword } = require('../crypto-security');
const { saveCheckin } = require('./checkin-records.service');

const DEMO_EMAIL = 'demo@mindguard.local';
const DEMO_PASSWORD = 'DemoPass2026';

const ENTRIES = [
  [21, 4, 2, 7.5, "Good week so far, finished my lab record and went out with friends after class."],
  [19, 4, 3, 7.0, "Bit stressed about the upcoming exams but I made a study plan and feel okay about it."],
  [17, 3, 3, 6.5, "Tired today and the assignments are piling up, but the weekend should help me catch up."],
  [15, 3, 4, 6.0, "I have been sleeping badly and worrying about my grades and the placement season a lot."],
  [13, 2, 4, 5.0, "Feeling exhausted and anxious all the time. I keep overthinking the exams and cannot concentrate."],
  [11, 2, 5, 4.5, "I feel so lonely and drained. Skipped classes again, my grades are dropping and nothing feels worth the effort."],
  [9, 2, 4, 5.5, "Still feeling low and tired, I have not talked to my friends in days and I do not see the point of studying."],
  [7, 3, 4, 6.0, "I called my sister last night and it helped a bit. Still anxious about exams but I slept better."],
  [5, 3, 3, 7.0, "Went for a walk with my roommate and we had chai. I feel a little lighter today and managed two hours of study."],
  [3, 4, 2, 7.5, "Good day, finished my revision plan and I am feeling calmer. Looking forward to the weekend."],
  [1, 4, 2, 8.0, "Feeling grateful today. Slept well, had a decent lab session and met friends for dinner."]
];

const seedDemoTx = db.transaction(() => {
  const fp = emailFingerprint(DEMO_EMAIL);
  const existing = db.prepare('SELECT id FROM users WHERE email_fp = ?').get(fp);
  if (existing) {
    db.prepare('DELETE FROM users WHERE id = ?').run(existing.id);
  }

  const insertUser = db.prepare(`
    INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins, consent_at, created_at)
    VALUES (?, ?, ?, ?, 'student', 0, datetime('now'), datetime('now'))
  `);

  const info = insertUser.run(
    'Demo Student',
    fp,
    encryptText(DEMO_EMAIL),
    hashPassword(DEMO_PASSWORD)
  );

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);

  const now = Date.now();
  for (const [daysAgo, mood, stress, sleep, text] of ENTRIES) {
    const hoursJitter = (daysAgo * 7) % 6;
    const whenMs = now - (daysAgo * 86400000) - (hoursJitter * 3600000);
    const whenIso = new Date(whenMs).toISOString().replace('T', ' ').substring(0, 19);
    saveCheckin(user, text, mood, stress, sleep, whenIso);
  }

  return user;
});

function seedDemo() {
  return seedDemoTx();
}

module.exports = {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  seedDemo
};
