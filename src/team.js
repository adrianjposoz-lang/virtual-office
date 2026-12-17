// Edit this file to match YOUR team.
// "id" is the bot's public slug: bots send it in their status ping, and the Worker only accepts slugs listed here.
// dept: 'lead' | 'eng' | 'sales' | 'marketing' | 'ops'. look: how the little person is drawn.
// fixedSeat: always sits at its own desk, whatever its status. cloud: a generic cloud-agent slot that may send a PR label
// and shows as an empty desk when idle. A department with cols wraps into a second row of desks in front of the first.
export const DEPARTMENTS = {
  lead:      { name: 'LEAD OFFICE',  color: '#a8788a' },
  eng:       { name: 'ENGINEERING',  color: '#8a7fb0', row: 1, cx: -8.4, cols: 7 },
  marketing: { name: 'MARKETING',    color: '#b0805f', row: 1, cx: 7.4 },
  sales:     { name: 'SALES',  color: '#6f9a80', row: 2, cx: -14 },
  ops:       { name: 'OPS / ADMIN',  color: '#6b86a8', row: 2, cx: 3 },
};

/** @type {Array<{ id: string, name: string, tag: string, role: string, dept: string, fixedSeat?: boolean, cloud?: boolean, look: Record<string, any> }>} */
export const TEAM = [
  { id: 'grace', name: "Grace", tag: "Grace", role: "Primary assistant, routes work", dept: 'lead', fixedSeat: true, look: { g: 'f', skin: '#f1d3b5', hair: '#6b4226', hs: 'bob', outfit: '#eaa7b6', os: 'blouse-skirt', skirt: '#c97d8f', acc: ['pearls'] } },
  { id: 'eng-lead', name: "Engineering Lead", tag: "Eng Lead", role: "Runs engineering", dept: 'eng', look: { g: 'm', skin: '#9a6240', hair: '#1a1a1f', hs: 'short', outfit: '#4a5068', os: 'hoodie', acc: ['glasses'] } },
  { id: 'audit-eng', name: "Nightly Audit Engineer", tag: "Audit Eng", role: "Nightly audits", dept: 'eng', look: { g: 'm', skin: '#6e4129', hair: '#111111', hs: 'buzz', beard: true, outfit: '#2d4a6a', os: 'shirt' } },
  { id: 'tinkabot', name: "tinkabot", tag: "tinkabot", role: "Builds and tinkers", dept: 'eng', look: { g: 'x', skin: '#aab3bd', hair: '#aab3bd', hs: 'bald', outfit: '#d98a4a', os: 'shirt', acc: ['robot'] } },
  { id: 'dr-eggbot', name: "dr eggbot", tag: "dr eggbot", role: "Experiments and research", dept: 'eng', look: { g: 'x', skin: '#f6edd9', hair: '#f6edd9', hs: 'bald', outfit: '#f2f2ee', os: 'coat', acc: ['egg', 'glasses'] } },
  { id: 'sales-audit', name: "Sales Audit Manager", tag: "Sales Audit", role: "Audits the sales pipeline", dept: 'sales', look: { g: 'm', skin: '#c68b5e', hair: '#2a1c14', hs: 'short', outfit: '#7a3d3d', os: 'shirt', acc: ['tie'] } },
  { id: 'sora', name: "Sora", tag: "Sora", role: "Sales builder", dept: 'sales', look: { g: 'f', skin: '#f4dcc6', hair: '#b3452a', hs: 'ponytail', outfit: '#3aa89a', os: 'blouse-skirt', skirt: '#2f6f8a' } },
  { id: 'donald', name: "Donald", tag: "Donald", role: "Sales builder 2", dept: 'sales', look: { g: 'm', skin: '#f1d3b5', hair: '#2a1c14', hs: 'short', outfit: '#3b6fb5', os: 'shirt', acc: ['sailor'] } },
  { id: 'goofy', name: "Goofy", tag: "Goofy", role: "Sales builder 3", dept: 'sales', look: { g: 'm', skin: '#e6c09a', hair: '#1a1a1f', hs: 'short', outfit: '#d98a2b', os: 'shirt', pants: '#3a4d8a', acc: ['goofy'] } },
  { id: 'mickey', name: "Mickey", tag: "Mickey", role: "Sales trainer", dept: 'sales', look: { g: 'm', skin: '#e6c09a', hair: '#111111', hs: 'short', outfit: '#c9453b', os: 'shirt', pants: '#222222', acc: ['mickey'] } },
  { id: 'dialer', name: "batch dialer manager", tag: "Dialer", role: "Runs the batch dialer", dept: 'sales', look: { g: 'f', skin: '#9a6240', hair: '#1a1a1f', hs: 'curly', outfit: '#6a5aa8', os: 'dress', acc: ['headset'] } },
  { id: 'marketing', name: "RSC Marketing", tag: "Marketing", role: "Marketing lead", dept: 'marketing', look: { g: 'm', skin: '#f1d3b5', hair: '#c9a050', hs: 'short', outfit: '#8a5a3a', os: 'shirt', acc: ['lanyard'] } },
  { id: 'ad-watch', name: "Ad Watch", tag: "Ad Watch", role: "Watches ad spend", dept: 'marketing', look: { g: 'm', skin: '#6e4129', hair: '#111111', hs: 'short', beard: true, outfit: '#2d7a8a', os: 'hoodie', acc: ['glasses'] } },
  { id: 'campaign', name: "Campaign Manager", tag: "Campaign", role: "Runs campaigns", dept: 'marketing', look: { g: 'f', skin: '#e6c09a', hair: '#5a3a22', hs: 'long', outfit: '#d9a441', os: 'blouse-skirt', skirt: '#3b4a6b' } },
  { id: 'content', name: "Content & Creative", tag: "Content", role: "Content and design", dept: 'marketing', look: { g: 'f', skin: '#c68b5e', hair: '#7a2d6a', hs: 'bun', outfit: '#e0706b', os: 'dress', acc: ['beret'] } },
  { id: 'listings', name: "Listings & Reviews", tag: "Listings", role: "Listings and reviews", dept: 'marketing', look: { g: 'm', skin: '#f4dcc6', hair: '#d8d2c8', hs: 'short', outfit: '#4e8a5a', os: 'shirt', pants: '#5a5a66', acc: ['lanyard'] } },
  { id: 'claire', name: "Claire", tag: "Claire", role: "Comms manager", dept: 'ops', look: { g: 'f', skin: '#f4dcc6', hair: '#c9a050', hs: 'ponytail', outfit: '#7aa7d9', os: 'dress', acc: ['headset'] } },
  { id: 'nora', name: "Nora", tag: "Nora", role: "IT admin", dept: 'ops', look: { g: 'f', skin: '#9a6240', hair: '#1a1a1f', hs: 'bob', outfit: '#7b5ea7', os: 'blouse-skirt', skirt: '#3d3358' } },
  { id: 'pc-help', name: "PC Help", tag: "PC Help", role: "Desktop support", dept: 'ops', look: { g: 'm', skin: '#e6c09a', hair: '#2a1c14', hs: 'buzz', outfit: '#555d70', os: 'hoodie', acc: ['headset'] } },
  { id: 'ai-drian', name: "Ai-drian", tag: "Ai-drian", role: "Adrian's stand-in", dept: 'ops', look: { g: 'm', skin: '#e6c09a', hair: '#5a3a22', hs: 'short', outfit: '#2d3b55', os: 'shirt', acc: ['tie'] } },
  { id: 'track-record', name: "Track Record Review", tag: "Track Rec", role: "Reviews track records", dept: 'ops', look: { g: 'f', skin: '#f1d3b5', hair: '#2a1c14', hs: 'long', outfit: '#8aa05a', os: 'blouse-skirt', skirt: '#4a4f63', acc: ['glasses'] } },
  { id: 'photo', name: "Photo Collage", tag: "Photo", role: "Makes photo collages", dept: 'ops', look: { g: 'f', skin: '#c68b5e', hair: '#b3452a', hs: 'bob', outfit: '#e0a050', os: 'dress' } },
  { id: 'recon', name: "Recon", tag: "Recon", role: "Engineering researcher", dept: 'eng', look: { g: 'm', skin: '#c68b5e', hair: '#1a1a1f', hs: 'short', outfit: '#4f6b3a', os: 'hoodie', acc: ['glasses'] } },
  { id: 'planner', name: "Planner", tag: "Planner", role: "Writes PR briefs", dept: 'eng', look: { g: 'f', skin: '#f1d3b5', hair: '#5a3a22', hs: 'bun', outfit: '#8a6fb5', os: 'blouse-skirt', skirt: '#3d3358', acc: ['lanyard'] } },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `cloud-${n}`, name: `Cloud agent ${n}`, tag: `Cloud ${n}`, role: 'Cloud agent run by Engineering Lead', dept: 'eng', cloud: true, look: { g: 'x', skin: '#aab3bd', hair: '#aab3bd', hs: 'bald', outfit: '#5b8fd9', os: 'hoodie', acc: ['robot'] } })),
];
