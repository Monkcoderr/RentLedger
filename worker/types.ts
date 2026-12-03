export interface Bindings {
  DB: D1Database
  SESSION_SECRET: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
}

export interface SessionPayload {
  sub: 'owner'
  ver: number
  iat: number
  exp: number
}

export interface AppEnv {
  Bindings: Bindings
  Variables: {
    session: SessionPayload
  }
}
