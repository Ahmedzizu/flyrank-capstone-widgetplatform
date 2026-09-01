// Boundary validation. Every public/authenticated payload passes through here
// before it touches business logic, so bad input becomes a clean 4xx, never a 500.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WIDGET_TYPES = ["signup_form", "contact_form", "cta", "popover"];

function isUuid(value) {
  return typeof value === "string" && UUID_RE.test(value);
}

function str(value) {
  return typeof value === "string" ? value.trim() : "";
}

// --- Auth ---

function validateCredentials(body) {
  const errors = [];
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  if (!EMAIL_RE.test(email)) errors.push({ field: "email", message: "A valid email is required" });
  if (password.length < 8) {
    errors.push({ field: "password", message: "Password must be at least 8 characters" });
  }
  return { valid: errors.length === 0, errors, value: { email, password } };
}

// --- Widgets ---

function validateWidgetCreate(body) {
  const errors = [];
  const type = str(body.type) || "contact_form";
  const title = str(body.title);
  const description = body.description == null ? null : str(body.description);
  const button_text = body.button_text == null ? null : str(body.button_text);

  if (!WIDGET_TYPES.includes(type)) {
    errors.push({ field: "type", message: `type must be one of: ${WIDGET_TYPES.join(", ")}` });
  }
  if (title.length < 1 || title.length > 120) {
    errors.push({ field: "title", message: "title is required (1-120 chars)" });
  }
  if (description && description.length > 500) {
    errors.push({ field: "description", message: "description must be <= 500 chars" });
  }
  if (button_text && button_text.length > 60) {
    errors.push({ field: "button_text", message: "button_text must be <= 60 chars" });
  }

  return {
    valid: errors.length === 0,
    errors,
    value: { type, title, description, button_text }
  };
}

function validateWidgetUpdate(body) {
  const errors = [];
  const value = {};

  if (body.type !== undefined) {
    const type = str(body.type);
    if (!WIDGET_TYPES.includes(type)) {
      errors.push({ field: "type", message: `type must be one of: ${WIDGET_TYPES.join(", ")}` });
    } else {
      value.type = type;
    }
  }
  if (body.title !== undefined) {
    const title = str(body.title);
    if (title.length < 1 || title.length > 120) {
      errors.push({ field: "title", message: "title must be 1-120 chars" });
    } else {
      value.title = title;
    }
  }
  if (body.description !== undefined) {
    const description = str(body.description);
    if (description.length > 500) {
      errors.push({ field: "description", message: "description must be <= 500 chars" });
    } else {
      value.description = description;
    }
  }
  if (body.button_text !== undefined) {
    const button_text = str(body.button_text);
    if (button_text.length < 1 || button_text.length > 60) {
      errors.push({ field: "button_text", message: "button_text must be 1-60 chars" });
    } else {
      value.button_text = button_text;
    }
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") {
      errors.push({ field: "enabled", message: "enabled must be a boolean" });
    } else {
      value.enabled = body.enabled;
    }
  }

  if (Object.keys(value).length === 0 && errors.length === 0) {
    errors.push({ field: "_", message: "no updatable fields provided" });
  }
  return { valid: errors.length === 0, errors, value };
}

// --- Public submission ---

const LIMITS = { name: 120, email: 255, message: 2000 };

function validateSubmission(body) {
  const errors = [];

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { valid: false, errors: [{ field: "_", message: "body must be a JSON object" }] };
  }

  const name = str(body.name);
  const email = str(body.email).toLowerCase();
  const message = str(body.message);

  if (name.length < 1) errors.push({ field: "name", message: "name is required" });
  if (name.length > LIMITS.name) {
    errors.push({ field: "name", message: `name must be <= ${LIMITS.name} chars` });
  }
  if (!EMAIL_RE.test(email) || email.length > LIMITS.email) {
    errors.push({ field: "email", message: "a valid email is required" });
  }
  if (message.length < 1) errors.push({ field: "message", message: "message is required" });
  if (message.length > LIMITS.message) {
    errors.push({ field: "message", message: `message must be <= ${LIMITS.message} chars` });
  }

  return { valid: errors.length === 0, errors, value: { name, email, message } };
}

module.exports = {
  isUuid,
  WIDGET_TYPES,
  validateCredentials,
  validateWidgetCreate,
  validateWidgetUpdate,
  validateSubmission
};
