// Demo data: EVERY name, outlet, place, story and draft below is made up for the public /demo page.
// No real faculty, reporters, outlets or news. Links point only to example.com (a reserved domain).
// Never newsjack tragedy: no death, injury, disaster or crime stories here, not even flagged ones.
// Persona: "Maria", a made-up media relations director who reviews and sends her own pitches.

export const DEMO_BANNER = "Demo with made-up data. Nothing here is real or sent.";
export const DEMO_PERSONA = "Maria";

const MIN = 60 * 1000;
// Times are relative to "now" so the cards read "New today" whenever the demo is opened.
const ago = (now, minutes) => new Date(now - minutes * MIN).toISOString();

const EXPERTS = {
  ports: { id: "demo-e1", name: "Dr. Taylor Placeholder", title: "Associate Professor (fictional)", department: "Supply Chain Management", expertise: "ports, container shipping, holiday inventory", matchReason: "Beat match: ports and shipping" },
  housing: { id: "demo-e2", name: "Prof. Jordan Sampleton", title: "Professor (fictional)", department: "Real Estate", expertise: "mortgage rates, first-time buyers", matchReason: "Beat match: housing" },
  pricing: { id: "demo-e3", name: "Dr. Robin Madeup", title: "Assistant Professor (fictional)", department: "Marketing", expertise: "dynamic pricing, consumer behavior", matchReason: "Beat match: dynamic pricing", needsCoaching: true },
  tourism: { id: "demo-e4", name: "Dr. Casey Inventa", title: "Associate Professor (fictional)", department: "Hospitality Management", expertise: "tourism demand, hotel pricing", matchReason: "Beat match: tourism" },
  banking: { id: "demo-e5", name: "Prof. Avery Notreal", title: "Professor (fictional)", department: "Finance", expertise: "community banks, deposits", matchReason: "Beat match: banking" },
};

const STORY_DEFS = [
  { id: "demo-ports", minutes: 35, beat: "ports-shipping", score: 88, spiking: true, expert: "ports",
    title: "Port of Bayview reports record container line-up before the holiday rush (fictional)",
    outlet: "Bayview Business Ledger (fictional)",
    angle: "A supply-chain professor explains what a port backlog means for holiday shelves and prices.",
    reporters: [
      { name: "Morgan Inventedname", outlet: "The Daily Fictional Journal", tier: "Top priority", known: true },
      { name: "Riley Pretendwriter", outlet: "Bayview Business Ledger (fictional)", tier: "Florida", known: false },
      { name: "Sam Storyteller", outlet: "Freight Weekly Example", tier: "Trade", known: false },
    ] },
  { id: "demo-housing", minutes: 80, beat: "housing", score: 74, expert: "housing",
    title: "Mortgage rates dip as Sunnyvale County home listings climb (fictional)",
    outlet: "Sunnyvale Example Times (fictional)",
    angle: "What a small rate dip really means for first-time buyers this winter.",
    reporters: [
      { name: "Alex Notarealname", outlet: "The Daily Fictional Journal", tier: "Top priority", known: true },
      { name: "Drew Makebelieve", outlet: "Sunnyvale Example Times (fictional)", tier: "Florida", known: true },
    ] },
  { id: "demo-pricing", minutes: 140, beat: "dynamic-pricing", score: 69, expert: "pricing",
    title: "Theme-park chain Funland tests surge pricing for weekend tickets (fictional)",
    outlet: "Example Consumer Wire (fictional)",
    angle: "Is surge pricing fair? A marketing professor on how shoppers react.",
    reporters: [
      { name: "Jamie Fakeby", outlet: "The Daily Fictional Journal", tier: "Top priority", known: false },
      { name: "Quinn Samplewriter", outlet: "Example Consumer Wire (fictional)", tier: "National", known: false },
    ] },
  { id: "demo-tourism", minutes: 200, beat: "tourism", score: 63, expert: "tourism",
    title: "Coastal town of Palmhaven expects busiest winter season yet (fictional)",
    outlet: "Palmhaven Gazette (fictional)",
    angle: "Why winter visitors keep coming back, and what hotels charge for it.",
    reporters: [
      { name: "Parker Imaginary", outlet: "The Daily Fictional Journal", tier: "Top priority", known: true },
      { name: "Rowan Pretend", outlet: "Palmhaven Gazette (fictional)", tier: "Florida", known: false },
    ] },
  { id: "demo-banking", minutes: 260, beat: "banking", score: 58, expert: "banking",
    title: "Small Example Credit Union adds weekend branch hours (fictional)",
    outlet: "Example Money Daily (fictional)",
    angle: "Why community banks are competing on service hours, not just rates.",
    reporters: [
      { name: "Kendall Notreal", outlet: "The Daily Fictional Journal", tier: "Top priority", known: true },
    ] },
];

const DRAFTS = {
  "demo-ports": {
    subject: "Expert available: what the Bayview port line-up means for holiday shelves",
    body: "Hi [Reporter],\n\nYour story on the container line-up at the Port of Bayview caught my eye. Dr. Taylor Placeholder, who studies ports and holiday inventory, can explain in plain terms what a backlog like this means for prices and empty shelves in December.\n\nDr. Placeholder is available for a phone or video interview today or tomorrow. [confirm availability]\n\nBest,\nMaria\nMedia Relations (demo persona)",
    followUp: "Following up in case a quick expert view on the port backlog helps your next piece.",
  },
};
const genericDraft = (s, e) => ({
  subject: `Expert available: ${s.angle.replace(/\.$/, "")}`,
  body: `Hi [Reporter],\n\nI saw your coverage of "${s.title}". ${e.name} (${e.department}) can offer a clear, data-based take: ${s.angle}\n\n${e.name} is available for a short interview this week. [confirm availability]\n\nBest,\nMaria\nMedia Relations (demo persona)`,
  followUp: "Following up in case this angle is useful for your next story.",
});

// Builds the full demo dataset. `now` is injectable for tests.
export function demoData(now = Date.now()) {
  const stories = STORY_DEFS.map((d, i) => {
    const e = EXPERTS[d.expert];
    return {
      id: d.id, title: d.title, url: `https://example.com/demo/${d.id}`, outlet: d.outlet, beat: d.beat,
      score: d.score, rank: i + 1, sensitive: false, sensitiveReason: null, firstSeen: ago(now, d.minutes),
      spiking: d.spiking === true, angle: d.angle, topExpert: { name: e.name, needsCoaching: e.needsCoaching === true },
    };
  });
  const details = {};
  const drafts = {};
  for (const [i, d] of STORY_DEFS.entries()) {
    const e = EXPERTS[d.expert];
    const others = Object.values(EXPERTS).filter((x) => x !== e).slice(0, 1);
    details[d.id] = {
      story: stories[i],
      angles: [d.angle],
      experts: [e, ...others],
      reporters: d.reporters.map((r) => ({ ...r, sourceUrl: `https://example.com/demo/${d.id}/byline` })),
    };
    drafts[d.id] = DRAFTS[d.id] || genericDraft(d, e);
  }
  return { stories, details, drafts };
}
