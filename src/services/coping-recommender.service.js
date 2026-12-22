/**
 * Personalized coping activities and context-aware next steps.
 */
const ACTIVITIES = [
  {
    id: "box_breathing",
    title: "Box breathing (4 minutes)",
    minutes: 4,
    how: "Breathe in for 4 counts, hold 4, out 4, hold 4. Repeat for about 8 rounds, shoulders loose.",
    for: ["anxiety", "stress", "academic pressure"]
  },
  {
    id: "grounding",
    title: "5-4-3-2-1 grounding",
    minutes: 5,
    how: "Name 5 things you see, 4 you can touch, 3 you hear, 2 you smell, 1 you taste. It pulls attention out of spiralling thoughts.",
    for: ["anxiety"]
  },
  {
    id: "brain_dump",
    title: "Ten-minute brain dump",
    minutes: 10,
    how: "Write every worry or task without editing. Then circle only what you can act on this week.",
    for: ["anxiety", "academic pressure", "future worries"]
  },
  {
    id: "study_chunks",
    title: "Shrink the study load",
    minutes: 15,
    how: "Pick one subject, one topic, 25 minutes. Then a 5 minute break. Stop after two rounds and mark it done.",
    for: ["academic pressure", "fatigue", "hopelessness"]
  },
  {
    id: "behavioural_activation",
    title: "One small thing you used to enjoy",
    minutes: 15,
    how: "Choose something tiny you once liked (a song, a short walk, a doodle). Do it for 15 minutes even if you do not feel like it, then note your mood after.",
    for: ["sadness", "hopelessness", "fatigue"]
  },
  {
    id: "walk",
    title: "Ten-minute outdoor walk",
    minutes: 10,
    how: "Go outside without headphones if you can. Light and movement lift energy and help sleep later.",
    for: ["sadness", "fatigue", "anger", "anxiety"]
  },
  {
    id: "reach_out",
    title: "Send one message to someone",
    minutes: 5,
    how: "Text a friend or family member. It can be 'free for a chai this week?' No need to explain everything.",
    for: ["loneliness", "social connection", "sadness"]
  },
  {
    id: "self_compassion",
    title: "Talk to yourself like a friend",
    minutes: 8,
    how: "Write what you would say to a close friend in your exact situation. Then read it back to yourself.",
    for: ["hopelessness", "sadness", "future worries"]
  },
  {
    id: "wind_down",
    title: "Night wind-down routine",
    minutes: 20,
    how: "Screens away 30 minutes before bed, dim lights, same bedtime for three nights. Park worries on paper first.",
    for: ["sleep", "fatigue"]
  },
  {
    id: "pmr",
    title: "Progressive muscle relaxation",
    minutes: 10,
    how: "Tense then release each muscle group from feet to face, 5 seconds tense, 10 seconds release.",
    for: ["anxiety", "sleep", "anger"]
  },
  {
    id: "anger_pause",
    title: "Cool-down before you respond",
    minutes: 5,
    how: "Step away for five minutes, drink water, and write the message you want to send but do not send it yet.",
    for: ["anger"]
  },
  {
    id: "gratitude",
    title: "Three small good things",
    minutes: 5,
    how: "Write three things that went even slightly well today and why. Small and specific counts.",
    for: ["sadness", "calm", "joy", "hopelessness"]
  },
  {
    id: "family_talk",
    title: "Pick one person to be honest with",
    minutes: 15,
    how: "Choose someone you trust and tell them one real thing about how this week has been.",
    for: ["family", "relationships", "loneliness"]
  },
  {
    id: "budget_plan",
    title: "Write down the money worry",
    minutes: 10,
    how: "List the exact amount, the deadline and one person or office who could help (accounts section, scholarship cell).",
    for: ["money"]
  },
  {
    id: "body_check",
    title: "Body basics check",
    minutes: 5,
    how: "Water, a proper meal, and a few minutes of light. If a physical symptom keeps going, tell a doctor.",
    for: ["physical health", "fatigue"]
  }
];

const FALLBACK = ["gratitude", "walk", "box_breathing"];

function pickActivities(dominant, shares, themes, stress, sleepHours, k = 3) {
  const tags = {};
  if (dominant && dominant !== "neutral") {
    tags[dominant] = (tags[dominant] || 0) + 3;
  }
  for (const emo in shares) {
    const share = shares[emo];
    if (share >= 0.2) {
      tags[emo] = (tags[emo] || 0) + 2 * share;
    }
  }
  themes.forEach((th, idx) => {
    tags[th] = (tags[th] || 0) + 1.5 + Math.max(0, themes.length - 1 - idx) * 0.1;
  });
  if (stress && stress >= 4) {
    tags.stress = (tags.stress || 0) + 2;
    tags.anxiety = (tags.anxiety || 0) + 1;
  }
  if (sleepHours !== null && sleepHours !== undefined && (sleepHours < 6 || sleepHours > 10)) {
    tags.sleep = (tags.sleep || 0) + 3;
  }

  const scored = [];
  for (const a of ACTIVITIES) {
    let s = 0;
    for (const t of a.for) {
      if (tags[t]) s += tags[t];
    }
    scored.push([s, a]);
  }
  scored.sort((a, b) => b[0] - a[0]);

  const chosen = scored.filter(p => p[0] > 0).slice(0, k).map(p => p[1]);
  for (const fid of FALLBACK) {
    if (chosen.length >= k) break;
    const a = ACTIVITIES.find(x => x.id === fid);
    if (a && !chosen.some(x => x.id === fid)) {
      chosen.push(a);
    }
  }

  const reasons = {
    anxiety: "your words suggest worry or tension",
    sadness: "low mood showed up in your check-in",
    loneliness: "you mentioned feeling disconnected",
    hopelessness: "some of your wording sounded discouraged",
    fatigue: "tiredness came through",
    anger: "frustration came through",
    sleep: "your sleep looks off balance",
    "academic pressure": "academic pressure is a theme in your note",
    "social connection": "social connection came up in your note",
    stress: "you rated your stress high",
    family: "family came up in your check-in",
    relationships: "relationship stress showed up in your note",
    money: "money worries came up in your check-in",
    "physical health": "physical wellbeing showed up in your note",
    "future worries": "future or career worries came up in your check-in",
    calm: "your note reflected steadier energy",
    joy: "positive moments stood out in your check-in"
  };

  return chosen.map(a => {
    let bestReason = "a gentle general-purpose option";
    const sortedTargets = [...a.for].sort((t1, t2) => (tags[t2] || 0) - (tags[t1] || 0));
    for (const t of sortedTargets) {
      if (reasons[t] && (tags[t] || 0) > 0) {
        bestReason = reasons[t];
        break;
      }
    }
    const cleanA = { ...a };
    delete cleanA.for;
    cleanA.why = bestReason;
    return cleanA;
  });
}

function nextSteps(level, crisis, trend, themes) {
  const steps = [];
  if (crisis) {
    steps.push({
      priority: "now",
      text: "Please contact a helpline or someone you trust right now, and if you might act on these thoughts, call emergency services (112 in India). You do not have to handle tonight alone."
    });
    steps.push({
      priority: "now",
      text: "If you can, move to a place where a person is nearby, and tell them you are not okay."
    });
    return steps;
  }

  if (level === "high") {
    steps.push({
      priority: "today",
      text: "Talk to a person today: a campus counsellor, a doctor, or someone you trust. Share your last few check-ins if that helps you start."
    });
  } else if (level === "elevated") {
    steps.push({
      priority: "this week",
      text: "Book a conversation with your campus counselling cell or a doctor this week, and tell one trusted person how you have been."
    });
  } else if (level === "moderate") {
    steps.push({
      priority: "2-3 days",
      text: "Try one suggested activity today and check in again in two to three days to see whether it moves your mood."
    });
  } else {
    steps.push({
      priority: "routine",
      text: "Things look steady. Keep your sleep, meals and social contact regular, and keep checking in weekly."
    });
  }

  if (trend.direction === "worsening" && ["moderate", "elevated", "high"].includes(level)) {
    steps.push({
      priority: "this week",
      text: "Your last few check-ins are trending upward in risk. That pattern is worth telling someone about, even if today feels manageable."
    });
  }

  if (trend.direction === "improving" && ["low", "moderate"].includes(level)) {
    steps.push({
      priority: "routine",
      text: "Your recent check-ins are improving. Notice what has changed (sleep, people, routine) and keep it going."
    });
  }

  if (themes.includes("academic pressure") && level !== "low") {
    steps.push({
      priority: "this week",
      text: "Academic pressure is showing up. A mentor, class coordinator or faculty advisor can often adjust deadlines or workload if you ask early."
    });
  }

  if (themes.includes("sleep")) {
    steps.push({
      priority: "routine",
      text: "Sleep came up in your note. Keeping a fixed wake-up time for a week is often the single most useful change; the wind-down activity can help."
    });
  }

  if (themes.includes("money")) {
    steps.push({
      priority: "this week",
      text: "Money worries came up. Your college accounts section or scholarship cell can often explain fee instalments or aid options if you ask."
    });
  }

  return steps;
}

module.exports = {
  ACTIVITIES,
  pickActivities,
  nextSteps
};
