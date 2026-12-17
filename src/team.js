// Edit this file to match YOUR team.
// "id" is what the status feed uses to say which bot a line belongs to (here: each bot's Grok Bot agent id).
// dept: 'lead' | 'eng' | 'sales' | 'marketing' | 'ops'. look: how the little person is drawn.
export const DEPARTMENTS = {
  lead:      { name: 'LEAD OFFICE',  color: '#a8788a' },
  eng:       { name: 'ENGINEERING',  color: '#8a7fb0', row: 1, cx: -10 },
  marketing: { name: 'MARKETING',    color: '#b0805f', row: 1, cx: 5 },
  sales:     { name: 'GHL / SALES',  color: '#6f9a80', row: 2, cx: -14 },
  ops:       { name: 'OPS / ADMIN',  color: '#6b86a8', row: 2, cx: 3 },
};

export const TEAM = [
  { id: '13cc608f-5a27-4c98-83d4-96e965ad4472', name: "Grace", tag: "Grace", role: "Primary assistant, routes work", dept: 'lead', look: { g: 'f', skin: '#f1d3b5', hair: '#6b4226', hs: 'bob', outfit: '#eaa7b6', os: 'blouse-skirt', skirt: '#c97d8f', acc: ['pearls'] } },
  { id: '0983c76c-41d7-4a9c-9de7-ecf042680b80', name: "Engineering Lead", tag: "Eng Lead", role: "Runs engineering", dept: 'eng', look: { g: 'm', skin: '#9a6240', hair: '#1a1a1f', hs: 'short', outfit: '#4a5068', os: 'hoodie', acc: ['glasses'] } },
  { id: 'e91a1bfc-2d7a-41e2-89aa-df07f9068184', name: "Nightly Audit Engineer", tag: "Audit Eng", role: "Nightly audits", dept: 'eng', look: { g: 'm', skin: '#6e4129', hair: '#111111', hs: 'buzz', beard: true, outfit: '#2d4a6a', os: 'shirt' } },
  { id: 'af57ffd5-f734-4847-91c9-21684011849f', name: "tinkabot", tag: "tinkabot", role: "Builds and tinkers", dept: 'eng', look: { g: 'x', skin: '#aab3bd', hair: '#aab3bd', hs: 'bald', outfit: '#d98a4a', os: 'shirt', acc: ['robot'] } },
  { id: '0f3097ae-8de7-4088-a5cf-5726fa13a6f9', name: "dr eggbot", tag: "dr eggbot", role: "Experiments and research", dept: 'eng', look: { g: 'x', skin: '#f6edd9', hair: '#f6edd9', hs: 'bald', outfit: '#f2f2ee', os: 'coat', acc: ['egg', 'glasses'] } },
  { id: '417045a6-a8c9-41dc-9930-60b3b0463711', name: "GHL Sales Audit Manager", tag: "GHL Audit", role: "Audits the sales pipeline", dept: 'sales', look: { g: 'm', skin: '#c68b5e', hair: '#2a1c14', hs: 'short', outfit: '#7a3d3d', os: 'shirt', acc: ['tie'] } },
  { id: '27fa1da5-cf43-4118-8c97-c841d3b45733', name: "Sora", tag: "Sora", role: "GHL builder", dept: 'sales', look: { g: 'f', skin: '#f4dcc6', hair: '#b3452a', hs: 'ponytail', outfit: '#3aa89a', os: 'blouse-skirt', skirt: '#2f6f8a' } },
  { id: '74f47a26-1ec2-44f6-a097-654429bb211d', name: "Donald", tag: "Donald", role: "GHL builder 2", dept: 'sales', look: { g: 'm', skin: '#f1d3b5', hair: '#2a1c14', hs: 'short', outfit: '#3b6fb5', os: 'shirt', acc: ['sailor'] } },
  { id: 'fbfca45a-22b5-4c1f-9ed2-a40212d232bb', name: "Goofy", tag: "Goofy", role: "GHL builder 3", dept: 'sales', look: { g: 'm', skin: '#e6c09a', hair: '#1a1a1f', hs: 'short', outfit: '#d98a2b', os: 'shirt', pants: '#3a4d8a', acc: ['goofy'] } },
  { id: 'fecf930b-d853-4d58-893f-a9c1f4f92668', name: "Mickey", tag: "Mickey", role: "GHL trainer", dept: 'sales', look: { g: 'm', skin: '#e6c09a', hair: '#111111', hs: 'short', outfit: '#c9453b', os: 'shirt', pants: '#222222', acc: ['mickey'] } },
  { id: 'ba3d4cb2-ac17-43ec-8c6b-4d8787d50b17', name: "batch dialer manager", tag: "Dialer", role: "Runs the batch dialer", dept: 'sales', look: { g: 'f', skin: '#9a6240', hair: '#1a1a1f', hs: 'curly', outfit: '#6a5aa8', os: 'dress', acc: ['headset'] } },
  { id: '2401095f-1e9a-4096-a2c8-560207756fd8', name: "RSC Marketing", tag: "Marketing", role: "Marketing lead", dept: 'marketing', look: { g: 'm', skin: '#f1d3b5', hair: '#c9a050', hs: 'short', outfit: '#8a5a3a', os: 'shirt', acc: ['lanyard'] } },
  { id: '32d4e964-a972-4b5f-b04d-a589108c2d45', name: "Ad Watch", tag: "Ad Watch", role: "Watches ad spend", dept: 'marketing', look: { g: 'm', skin: '#6e4129', hair: '#111111', hs: 'short', beard: true, outfit: '#2d7a8a', os: 'hoodie', acc: ['glasses'] } },
  { id: '5f803104-01f5-4139-8f5f-fb9632385cfc', name: "Campaign Manager", tag: "Campaign", role: "Runs campaigns", dept: 'marketing', look: { g: 'f', skin: '#e6c09a', hair: '#5a3a22', hs: 'long', outfit: '#d9a441', os: 'blouse-skirt', skirt: '#3b4a6b' } },
  { id: '7a97e28d-af76-46ba-b38e-df926b460c5a', name: "Content & Creative", tag: "Content", role: "Content and design", dept: 'marketing', look: { g: 'f', skin: '#c68b5e', hair: '#7a2d6a', hs: 'bun', outfit: '#e0706b', os: 'dress', acc: ['beret'] } },
  { id: '7e1937a2-ef76-4fb0-bb42-d2ce207d721e', name: "Listings & Reviews", tag: "Listings", role: "Listings and reviews", dept: 'marketing', look: { g: 'm', skin: '#f4dcc6', hair: '#d8d2c8', hs: 'short', outfit: '#4e8a5a', os: 'shirt', pants: '#5a5a66', acc: ['lanyard'] } },
  { id: '8474973f-3a3a-4808-b4e3-1a38b40d8ec8', name: "Claire", tag: "Claire", role: "Comms manager", dept: 'ops', look: { g: 'f', skin: '#f4dcc6', hair: '#c9a050', hs: 'ponytail', outfit: '#7aa7d9', os: 'dress', acc: ['headset'] } },
  { id: 'c51a92ad-9878-40b2-b2b3-35594e2bcd00', name: "Nora", tag: "Nora", role: "Microsoft 365 admin", dept: 'ops', look: { g: 'f', skin: '#9a6240', hair: '#1a1a1f', hs: 'bob', outfit: '#7b5ea7', os: 'blouse-skirt', skirt: '#3d3358' } },
  { id: 'b17bc864-aa68-42c0-b9f4-87ad7a5ee69f', name: "Cloud PC Help", tag: "Cloud PC", role: "Cloud PC support", dept: 'ops', look: { g: 'm', skin: '#e6c09a', hair: '#2a1c14', hs: 'buzz', outfit: '#555d70', os: 'hoodie', acc: ['headset'] } },
  { id: '473ed11b-a94c-4f49-9794-5130cbed04cb', name: "Ai-drian", tag: "Ai-drian", role: "Adrian's stand-in on Teams", dept: 'ops', look: { g: 'm', skin: '#e6c09a', hair: '#5a3a22', hs: 'short', outfit: '#2d3b55', os: 'shirt', acc: ['tie'] } },
  { id: 'db4282f8-9fea-4269-be8f-5169bdb48f35', name: "Track Record Review", tag: "Track Rec", role: "Reviews track records", dept: 'ops', look: { g: 'f', skin: '#f1d3b5', hair: '#2a1c14', hs: 'long', outfit: '#8aa05a', os: 'blouse-skirt', skirt: '#4a4f63', acc: ['glasses'] } },
  { id: '8bf8767c-b713-4aad-8bc5-7136b808538c', name: "Photo Collage", tag: "Photo", role: "Makes photo collages", dept: 'ops', look: { g: 'f', skin: '#c68b5e', hair: '#b3452a', hs: 'bob', outfit: '#e0a050', os: 'dress' } },
];
