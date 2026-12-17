// Edit this file to match YOUR team. "id" is what a bot sends in its status report.
// dept: one of 'ops' | 'lending' | 'eng' | 'sales' | 'lead' (lead = the glass-walled corner office)
export const DEPARTMENTS = {
  ops:     { name: 'OPERATIONS',  color: '#6b86a8', center: [-4, -9], accessory: 'headset' },
  lending: { name: 'LENDING',     color: '#7a9a7e', center: [7, -9],  accessory: 'tie' },
  eng:     { name: 'ENGINEERING', color: '#9a7fa8', center: [-4, 0],  accessory: 'glasses' },
  sales:   { name: 'SALES',       color: '#b09068', center: [7, 0],   accessory: 'cap' },
  lead:    { name: 'LEAD OFFICE', color: '#a8788a', center: [-17, -10], accessory: 'bowtie' },
};

export const TEAM = [
  { id: 'grace',  name: 'Grace',            role: 'Lead / chief of staff',   dept: 'lead',    color: '#c4688c' },
  { id: 'nora',   name: 'Nora',             role: 'Microsoft 365 admin',     dept: 'ops',     color: '#4f86c6' },
  { id: 'comms',  name: 'Comms Manager', tag: 'Comms',    role: 'Communications',          dept: 'ops',     color: '#d98a4a' },
  { id: 'photo',  name: 'Photo Collage',    role: 'Photo collages',          dept: 'ops',     color: '#c9a53a' },
  { id: 'uw',     name: 'Underwriter',      role: 'Loan file conditions',    dept: 'lending', color: '#4e9a6a' },
  { id: 'track',  name: 'Track Record', tag: 'Track Rec',     role: 'Borrower track records',  dept: 'lending', color: '#3d9aa0' },
  { id: 'terms',  name: 'Term Sheets', tag: 'Terms',      role: 'Pricing and term sheets', dept: 'lending', color: '#7aa84a' },
  { id: 'eng',    name: 'Engineering Lead', tag: 'Eng Lead', role: 'Builds and reviews code', dept: 'eng',     color: '#8a6bc4' },
  { id: 'qa',     name: 'QA Bot',           role: 'Tests changes',           dept: 'eng',     color: '#b25f9e' },
  { id: 'docs',   name: 'Docs Bot',         role: 'Writes documentation',    dept: 'eng',     color: '#6b78c4' },
  { id: 'ghl',    name: 'GHL Audit',        role: 'Sales audit manager',     dept: 'sales',   color: '#c46b5a' },
  { id: 'follow', name: 'Follow-up Bot', tag: 'Follow-up',    role: 'Lead follow-up',          dept: 'sales',   color: '#a8864a' },
  { id: 'book',   name: 'Booking Bot',      role: 'Calendars and booking',   dept: 'sales',   color: '#5aa88c' },
];
