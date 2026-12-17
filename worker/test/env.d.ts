declare namespace Cloudflare {
  interface Env {
    KEYS: string;
    STORE: DurableObjectNamespace<import('../index.js').StatusStore>;
    GUARD: DurableObjectNamespace<import('../index.js').Guard>;
  }
  interface GlobalProps {
    mainModule: typeof import('../index.js');
  }
}
