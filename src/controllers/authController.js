const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const userModel = require("../models/userModel");
const { env } = require("../config/env");
const { validateCredentials } = require("../services/validation");

async function register(req, res) {
  const { valid, errors, value } = validateCredentials(req.body || {});
  if (!valid) return res.status(400).json({ errors });

  try {
    const passwordHash = await bcrypt.hash(value.password, 12);
    const user = await userModel.createUser(value.email, passwordHash);
    return res.status(201).json({ user });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Email is already registered" });
    }
    throw err;
  }
}

async function login(req, res) {
  const { valid, value } = validateCredentials(req.body || {});
  // Don't leak which field failed on the login path.
  if (!valid) return res.status(400).json({ error: "Email and password are required" });

  const user = await userModel.findByEmail(value.email);
  if (!user || !(await bcrypt.compare(value.password, user.password_hash))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const token = jwt.sign({ userId: user.id, email: user.email }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn
  });

  return res.status(200).json({ token, user: { id: user.id, email: user.email } });
}

module.exports = { register, login };
