import "express-session";

declare module "express-session" {
  interface SessionData {
    userId?: string; // stored as string because bigint cannot be serialized in the session store
    lastActivityAt?: number;
  }
}
