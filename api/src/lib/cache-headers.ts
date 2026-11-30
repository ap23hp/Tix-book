import type { RequestHandler } from "express";

// Cache-Control for the API (decision 072).
//
// Browsers reach the API through Vercel's rewrite, and Vercel's CDN honours
// the Cache-Control it gets from us. So every answer says who may keep it:
// nobody. That includes the public event list, search and event page: they
// carry "seats left", which is never cached anywhere (decision 063), and
// anything about the logged-in user must never reach a shared cache.
export const NO_STORE = "private, no-store";

export const noStoreByDefault: RequestHandler = (_req, res, next) => {
  res.set("Cache-Control", NO_STORE);
  next();
};
