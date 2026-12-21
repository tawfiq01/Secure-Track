import { Router } from "express";
import { z } from "zod";
import { changeOwnPassword, login } from "./auth.service.js";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(1),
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

// Self-service: the user changing their own password, not an admin resetting
// someone else's (users.service.ts's updateUser already covers that).
authRouter.put("/me/password", requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    await changeOwnPassword(actorFromRequest(req), currentPassword, newPassword);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});
