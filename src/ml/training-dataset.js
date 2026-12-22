/**
 * Training dataset builder: synthetic seed corpus & CSV loader.
 */
const fs = require('fs');

const DEPRESSED_CORE = [
  "i feel empty and numb most of the day",
  "i can't get out of bed anymore",
  "nothing makes me happy now",
  "i have lost interest in everything i used to love",
  "i feel like a burden to everyone around me",
  "i hate myself and i don't know why",
  "i'm so tired of pretending to be okay",
  "i cry myself to sleep almost every night",
  "i feel worthless and like i'm failing at everything",
  "i don't see the point of anything anymore",
  "i feel completely alone even when i'm around people",
  "my mind is full of dark thoughts i can't switch off",
  "i have no energy and no motivation to do anything",
  "i keep isolating myself from my friends",
  "i can't sleep and when i do i wake up exhausted",
  "i feel hopeless about my future",
  "everything feels heavy and grey",
  "i stopped eating properly and i don't even care",
  "i feel like i'm drowning and nobody notices",
  "i'm exhausted all the time but i can't rest",
  "i can't concentrate on studies and i keep failing",
  "i feel so guilty about everything",
  "i feel like nothing will ever get better",
  "i don't enjoy anything, not even food or music",
  "i am constantly anxious and sad and i don't know how to stop",
  "i feel like a failure and a disappointment",
  "i wake up every morning dreading the day",
  "i have been feeling really low for weeks",
  "i feel broken and i don't think anyone can fix me",
  "i can't stop crying for no reason",
  "i feel invisible and unwanted",
  "i'm tired of feeling this way every single day",
  "i've been so lonely lately and it keeps getting worse",
  "i'm stressed and overwhelmed all the time and nothing helps",
  "i feel anxious and exhausted and i can't see a way out",
  "i'm so stressed about exams that i can't breathe and i feel like giving up",
  "i feel lonely and sad every day and i don't tell anyone",
  "i'm exhausted and overwhelmed and i just want to disappear",
  "i have no one to talk to and i'm tired of being strong",
  "i feel numb, tired and completely unmotivated"
];

const DEPRESSED_CONTEXT = [
  "my grades are dropping and i can't make myself study",
  "my roommates think i'm fine but i'm not",
  "i skipped classes again this week",
  "my parents expect so much and i keep letting them down",
  "i haven't talked to anyone in days",
  "the hostel room feels like a cage",
  "placements are coming and i feel like a failure",
  "i used to love playing cricket but now i can't be bothered",
  "i lie in bed scrolling my phone for hours",
  "i don't reply to messages from my friends anymore",
  "even small tasks feel impossible",
  "i keep thinking everyone would be better off without me around"
];

const DEPRESSED_CLOSERS = [
  "i don't know what to do", "does anyone else feel like this", "i'm so tired",
  "i just want it to stop", "nobody understands", "maybe i'm just broken",
  "i feel so lost", "", "", ""
];

const NEUTRAL_CORE = [
  "had a great workout this morning and feel energized",
  "just finished my assignment and celebrating with friends",
  "anyone have recommendations for a good laptop for coding",
  "our college fest was so much fun",
  "i am excited for the weekend trip",
  "trying a new pasta recipe tonight",
  "can someone explain how recursion works",
  "my cat knocked over my plant again lol",
  "the match last night was unbelievable",
  "started learning guitar and loving it",
  "looking for study group partners for dbms",
  "got my internship offer today so happy",
  "the weather is lovely so i'm going for a walk",
  "feeling a bit stressed about exams but a good plan helps",
  "i was sad when the movie ended but it was a great film",
  "tired after the long trip but it was totally worth it",
  "i'm nervous about the presentation tomorrow but i've practiced a lot",
  "had a rough day but a chat with my friend helped",
  "bored, what series should i binge next",
  "need advice on choosing between two elective courses",
  "i feel happy and grateful today with my friends",
  "i feel calm and rested after getting a full night of sleep",
  "i feel proud of finishing my project before the deadline",
  "i feel peaceful sitting outside in the evening breeze",
  "i feel relieved that my presentation went smoothly",
  "i feel hopeful about the upcoming semester and new classes",
  "i feel content with how my week is going so far",
  "i feel steady and focused while revising my notes",
  "i feel energized after a morning run and good breakfast",
  "i feel thankful for my family calling to check in today",
  "i feel glad i went out for lunch instead of staying in",
  "i feel optimistic about the interview results next week",
  "i feel relaxed listening to music after lab ended",
  "i feel supported after talking things through with my roommate",
  "i feel motivated to start my new side project this weekend",
  "i feel cheerful today and enjoyed catching up with classmates",
  "i'm feeling good about balancing my studies and hobbies",
  "i'm grateful to have friends who always listen and help",
  "i feel fine today just reading quietly in the library",
  "i feel better after taking a short break and drinking water"
];

const NEUTRAL_CONTEXT = [
  "classes start early tomorrow so heading to bed",
  "grabbed coffee at the canteen with friends",
  "working in the library until late",
  "planning to visit home during the holidays",
  "need to buy new running shoes this weekend",
  "watching the cricket match with hostel mates"
];

function buildSeedCorpus() {
  const texts = [];
  const labels = [];
  const groups = [];

  for (let ci = 0; ci < DEPRESSED_CORE.length; ci++) {
    const c = DEPRESSED_CORE[ci];
    for (let k = 0; k < 12; k++) {
      const ctx = DEPRESSED_CONTEXT[(ci + k) % DEPRESSED_CONTEXT.length];
      const cl = DEPRESSED_CLOSERS[(ci + k * 3) % DEPRESSED_CLOSERS.length];
      texts.push(`${c}, ${ctx}${cl ? '. ' + cl : ''}`);
      labels.push(1);
      groups.push(`dep:${ci}`);
    }
  }

  for (let ci = 0; ci < NEUTRAL_CORE.length; ci++) {
    const c = NEUTRAL_CORE[ci];
    for (const ctx of NEUTRAL_CONTEXT) {
      texts.push(`${c}. ${ctx}`);
      labels.push(0);
      groups.push(`neu:${ci}`);
      texts.push(`${ctx}, and ${c}`);
      labels.push(0);
      groups.push(`neu:${ci}`);
    }
  }

  return { texts, labels, groups };
}

function loadCsv(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const texts = [];
  const labels = [];
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i].trim();
    if (!row) continue;
    const lastComma = row.lastIndexOf(',');
    if (lastComma === -1) continue;
    let text = row.substring(0, lastComma).trim();
    if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
      text = text.slice(1, -1).replace(/""/g, '"').trim();
    }
    const labelStr = row.substring(lastComma + 1).trim();
    if (!text) continue;
    if (labelStr !== '0' && labelStr !== '1') continue;
    texts.push(text);
    labels.push(parseInt(labelStr, 10));
  }
  return { texts, labels, groups: null };
}

module.exports = {
  buildSeedCorpus,
  loadCsv
};
