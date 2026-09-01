// Spam controls for the public submission endpoint.
//
// 1. Honeypot: the widget renders a hidden `website` field. Humans never see it;
//    bots fill every field. A non-empty value => spam.
// 2. Link-flood heuristic: a message stuffed with URLs is almost always spam.
//
// A spam hit is dropped SILENTLY – the caller returns the same 202 shape a real
// submission gets, so the bot learns nothing.

const URL_IN_TEXT = /\bhttps?:\/\//gi;
const MAX_LINKS = 2;

function check(body) {
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return { spam: true, reason: "honeypot" };
  }

  const message = typeof body.message === "string" ? body.message : "";
  const links = message.match(URL_IN_TEXT);
  if (links && links.length > MAX_LINKS) {
    return { spam: true, reason: "link_flood" };
  }

  return { spam: false, reason: null };
}

module.exports = { check };
