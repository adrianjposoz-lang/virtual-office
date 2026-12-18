declare namespace Cloudflare {
  interface Env {
    KEYS: string;
    STORE: DurableObjectNamespace<import('../index.js').StatusStore>;
    GUARD: DurableObjectNamespace<import('../index.js').Guard>;
    PRESENCE: DurableObjectNamespace<import('../index.js').PresenceStore>;
    MS_TENANT_ID?: string;
    MS_CLIENT_ID?: string;
    MS_CLIENT_SECRET?: string;
    STAFF_ROSTER_JSON?: string;
  }
  interface GlobalProps {
    mainModule: typeof import('../index.js');
  }
}
