export interface Bindings {
  DB: D1Database
  SESSION_SECRET: string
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
