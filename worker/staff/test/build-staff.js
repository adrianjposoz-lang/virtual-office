import { build } from 'vite';

// The staff Worker serves dist-staff through its ASSETS binding; a missing build would 404 silently.
export default async () => { await build({ mode: 'staff', logLevel: 'warn' }); };
