import { Router } from "express";
import { z } from "zod";
import { login } from "./auth.service.js";
import { requireAuth } from "../../middleware/requireAuth.js";

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

// UC-01 / UAT-001: sign in with (eventually) MFA. MFA verification itself is
// a follow-up step once mfaEnabled is true — not wired yet in this scaffold.
authRouter.post("/login", async (req, res, next) => {
  try {
    const { username, password } = loginSchema.parse(req.body);
    const user = await login(username, password, {
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });

    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.userId = user.id;
      req.session.lastActivityAt = Date.now();
      res.json({ user });
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie("securetrack.sid");
    res.status(204).send();
  });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
