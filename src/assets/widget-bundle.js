/* FlyRank embeddable widget loader.
 * Served as a versioned bundle: /widget.v<N>.js?id=<widgetId>
 * It figures out its own API origin + widget id from its <script> src,
 * fetches the widget config, renders a minimal form, and posts submissions
 * cross-origin (with an Idempotency-Key so retries store once).
 */
(function () {
  "use strict";

  var currentScript =
    document.currentScript ||
    (function () {
      var s = document.getElementsByTagName("script");
      return s[s.length - 1];
    })();

  var srcUrl;
  try {
    srcUrl = new URL(currentScript.src);
  } catch (e) {
    console.error("[flyrank-widget] cannot parse script src");
    return;
  }

  var widgetId = srcUrl.searchParams.get("id");
  var apiOrigin = srcUrl.origin;
  if (!widgetId) {
    console.error("[flyrank-widget] missing ?id= on script src");
    return;
  }

  var mountId = "flyrank-widget-" + widgetId;

  function getMount() {
    var el = document.getElementById(mountId);
    if (el) return el;
    el = document.createElement("div");
    el.id = mountId;
    if (currentScript.parentNode) {
      currentScript.parentNode.insertBefore(el, currentScript.nextSibling);
    } else {
      document.body.appendChild(el);
    }
    return el;
  }

  function idemKey() {
    return "wk-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function render(cfg) {
    var mount = getMount();
    mount.innerHTML = "";

    var form = document.createElement("form");
    form.setAttribute("novalidate", "");
    form.style.cssText =
      "max-width:360px;font-family:system-ui,Arial,sans-serif;border:1px solid #d9d9e3;" +
      "border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:10px";

    var h = document.createElement("h3");
    h.textContent = cfg.title || "Contact us";
    h.style.cssText = "margin:0;font-size:16px";

    var p = document.createElement("p");
    p.textContent = cfg.description || "";
    p.style.cssText = "margin:0;font-size:13px;color:#555";

    function field(tag, attrs) {
      var el = document.createElement(tag);
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, attrs[k]);
      });
      el.style.cssText = "padding:8px;font-size:14px;border:1px solid #ccc;border-radius:6px";
      return el;
    }

    var name = field("input", { name: "name", placeholder: "Name", required: "", maxlength: "120" });
    var email = field("input", {
      name: "email",
      type: "email",
      placeholder: "Email",
      required: "",
      maxlength: "255"
    });
    var message = field("textarea", {
      name: "message",
      placeholder: "Message",
      required: "",
      rows: "3",
      maxlength: "2000"
    });

    // Honeypot – hidden from humans, filled by bots.
    var honeypot = field("input", { name: "website", tabindex: "-1", autocomplete: "off" });
    honeypot.setAttribute("aria-hidden", "true");
    honeypot.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;opacity:0";

    var button = document.createElement("button");
    button.type = "submit";
    button.textContent = cfg.button_text || "Submit";
    button.style.cssText =
      "padding:9px 14px;font-size:14px;background:#005a9c;color:#fff;border:0;border-radius:6px;cursor:pointer";

    var status = document.createElement("div");
    status.setAttribute("role", "status");
    status.style.cssText = "font-size:13px;min-height:16px";

    form.append(h, p, name, email, message, honeypot, button, status);
    mount.appendChild(form);

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      button.disabled = true;
      status.style.color = "#555";
      status.textContent = "Sending…";

      fetch(apiOrigin + "/submissions/" + encodeURIComponent(widgetId), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey() },
        body: JSON.stringify({
          name: name.value,
          email: email.value,
          message: message.value,
          website: honeypot.value
        })
      })
        .then(function (r) {
          return r.json().then(function (data) {
            return { ok: r.ok, data: data };
          });
        })
        .then(function (res) {
          button.disabled = false;
          if (res.ok) {
            status.style.color = "#1a7f37";
            status.textContent = "Thanks! Your submission was received.";
            form.reset();
          } else {
            status.style.color = "#c0392b";
            var msg =
              (res.data && res.data.error) ||
              (res.data && res.data.errors && res.data.errors[0] && res.data.errors[0].message) ||
              "Submission failed";
            status.textContent = "Error: " + msg;
          }
        })
        .catch(function () {
          button.disabled = false;
          status.style.color = "#c0392b";
          status.textContent = "Network error — please try again.";
        });
    });
  }

  fetch(apiOrigin + "/widgets/" + encodeURIComponent(widgetId) + "/config")
    .then(function (r) {
      if (!r.ok) throw new Error("config " + r.status);
      return r.json();
    })
    .then(function (payload) {
      if (!payload.config) throw new Error("no config in response");
      render(payload.config);
    })
    .catch(function (err) {
      console.error("[flyrank-widget] failed to load:", err.message);
    });
})();
