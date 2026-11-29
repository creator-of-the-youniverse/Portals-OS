/**
 * public/youniverse-bridge.js
 *
 * Universal 1-line Sovereign Bridge + Ambient Atom FlowingLight Orb for standalone
 * *.itsyouonline.com apps (e.g., clubyouniverse.itsyouonline.com or any Google AI
 * Studio -> GitHub -> Vercel app).
 *
 * Usage in any standalone app's index.html:
 *   <script src="https://itsyouonline.com/youniverse-bridge.js" defer></script>
 * Optional attributes:
 *   data-homeverse="trader"       -> also adds a direct link to @trader's Homeverse
 *   data-position="top-right"     -> top-right | top-left | bottom-right | bottom-left
 *   data-gateway="https://itsyouonline.com"
 *   data-show-in-iframe="true"    -> show even inside Portals OS iframes (hidden by default)
 */
(function () {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__YOUNIVERSE_BRIDGE_MOUNTED__) return;

  var scriptEl = document.currentScript;
  var showInIframe =
    scriptEl && scriptEl.getAttribute("data-show-in-iframe") === "true";

  // Auto-hide when already running inside a Portals OS window or bubble iframe
  try {
    if (!showInIframe && window.self !== window.top) {
      return;
    }
  } catch (e) {
    if (!showInIframe) return;
  }

  window.__YOUNIVERSE_BRIDGE_MOUNTED__ = true;

  var gatewayRaw =
    (scriptEl && scriptEl.getAttribute("data-gateway")) ||
    "https://itsyouonline.com";
  var gatewayUrl = gatewayRaw.replace(/\/+$/, "");

  var homeverseHandle =
    (scriptEl && scriptEl.getAttribute("data-homeverse")) || "";
  homeverseHandle = homeverseHandle.trim().toLowerCase().replace(/^@+/, "");

  var position =
    (scriptEl && scriptEl.getAttribute("data-position")) || "top-right";

  var host = (window.location && window.location.hostname || "").toLowerCase();
  var subdomainMatch = host.match(/^([a-z0-9-]+)\.itsyouonline\.com$/);
  var currentSubdomain = subdomainMatch ? subdomainMatch[1] : "";

  var ownerSignInUrl =
    gatewayUrl +
    "/?owner_login=1" +
    (currentSubdomain
      ? "&from=" + encodeURIComponent(currentSubdomain)
      : "");

  var homeverseUrl = homeverseHandle
    ? "https://" + homeverseHandle + ".itsyouonline.com"
    : "";

  var posStyles = {
    "top-right": "top: 14px; right: 14px;",
    "top-left": "top: 14px; left: 14px;",
    "bottom-right": "bottom: 14px; right: 14px;",
    "bottom-left": "bottom: 14px; left: 14px;",
  };
  var cornerCss = posStyles[position] || posStyles["top-right"];

  function recordMultiverseVisit() {
    try {
      var key = "atom_multiverse_observations_v1";
      var raw = window.localStorage.getItem(key);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list.push({
        kind: "screen_visit",
        host: host || "standalone",
        path: (window.location && window.location.pathname) || "/",
        timestamp: new Date().toISOString(),
      });
      window.localStorage.setItem(key, JSON.stringify(list.slice(-50)));
    } catch (e) {
      // Ignore storage errors in restricted contexts
    }
  }

  function startAmbientAtomOrb(shadow) {
    var canvas = document.createElement("canvas");
    canvas.setAttribute(
      "style",
      "position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 2147482999;"
    );
    shadow.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var reducedMotion = false;
    try {
      reducedMotion =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {
      reducedMotion = false;
    }

    var width = 0;
    var height = 0;
    var mouse = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.35 };
    var orb = { x: mouse.x, y: mouse.y };
    var particles = [];

    function resize() {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }
    resize();

    for (var i = 0; i < (reducedMotion ? 8 : 28); i++) {
      particles.push({
        x: orb.x,
        y: orb.y,
        vx: (Math.random() - 0.5) * 0.6,
        vy: (Math.random() - 0.5) * 0.6,
        r: Math.random() * 2 + 1,
        life: Math.random(),
      });
    }

    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", function (e) {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    });

    function drawFrame(time) {
      ctx.clearRect(0, 0, width, height);

      if (!reducedMotion) {
        orb.x += (mouse.x - orb.x) * 0.06;
        orb.y += (mouse.y - orb.y) * 0.06;
      } else {
        orb.x = width - 72;
        orb.y = 72;
      }

      var pulse = reducedMotion ? 1 : 1 + Math.sin((time || 0) * 0.0025) * 0.08;
      var radius = 56 * pulse;
      var grad = ctx.createRadialGradient(orb.x, orb.y, 2, orb.x, orb.y, radius);
      grad.addColorStop(0, "rgba(34, 211, 238, 0.32)");
      grad.addColorStop(0.45, "rgba(168, 85, 247, 0.16)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(165, 243, 252, 0.85)";
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      if (!reducedMotion) {
        for (var j = 0; j < particles.length; j++) {
          var p = particles[j];
          p.x += p.vx + (orb.x - p.x) * 0.025;
          p.y += p.vy + (orb.y - p.y) * 0.025;
          p.life -= 0.008;
          if (p.life <= 0) {
            p.x = orb.x + (Math.random() - 0.5) * 20;
            p.y = orb.y + (Math.random() - 0.5) * 20;
            p.vx = (Math.random() - 0.5) * 0.8;
            p.vy = (Math.random() - 0.5) * 0.8;
            p.life = 1;
          }
          ctx.fillStyle = "rgba(192, 132, 252, " + (p.life * 0.45).toFixed(2) + ")";
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
        window.requestAnimationFrame(drawFrame);
      }
    }

    if (reducedMotion) {
      drawFrame(0);
    } else {
      window.requestAnimationFrame(drawFrame);
    }
  }

  function mount() {
    if (!document.body) return;

    recordMultiverseVisit();

    var hostNode = document.createElement("div");
    hostNode.id = "youniverse-sovereign-bridge";
    hostNode.setAttribute(
      "style",
      "position: fixed; " + cornerCss + " z-index: 2147483000;"
    );

    var shadow = hostNode.attachShadow({ mode: "open" });
    startAmbientAtomOrb(shadow);

    var style = document.createElement("style");
    style.textContent = [
      ":host { all: initial; }",
      ".pill {",
      "  position: relative; z-index: 2147483001;",
      "  display: inline-flex; align-items: center; gap: 8px;",
      "  padding: 6px 10px; border-radius: 9999px;",
      "  background: rgba(9, 9, 11, 0.88);",
      "  border: 1px solid rgba(168, 85, 247, 0.35);",
      "  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.55), 0 0 20px rgba(6, 182, 212, 0.16);",
      "  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);",
      "  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;",
      "  color: #f4f4f5; font-size: 11px; line-height: 1;",
      "}",
      ".dot {",
      "  width: 7px; height: 7px; border-radius: 9999px;",
      "  background: linear-gradient(135deg, #22d3ee, #a855f7);",
      "  box-shadow: 0 0 8px rgba(34, 211, 238, 0.8);",
      "  flex: none;",
      "}",
      "a.btn {",
      "  display: inline-flex; align-items: center; gap: 5px;",
      "  padding: 5px 9px; border-radius: 9999px;",
      "  text-decoration: none; font-weight: 600; font-size: 11px;",
      "  transition: background 0.15s ease, color 0.15s ease, transform 0.15s ease;",
      "  white-space: nowrap;",
      "}",
      "a.portals {",
      "  color: #e4e4e7; background: rgba(255, 255, 255, 0.07);",
      "  border: 1px solid rgba(255, 255, 255, 0.12);",
      "}",
      "a.portals:hover { background: rgba(255, 255, 255, 0.16); color: #ffffff; }",
      "a.owner {",
      "  color: #09090b; background: linear-gradient(90deg, #22d3ee, #a855f7);",
      "  border: 1px solid transparent;",
      "}",
      "a.owner:hover { filter: brightness(1.1); }",
      "a.homeverse {",
      "  color: #a5f3fc; background: rgba(6, 182, 212, 0.14);",
      "  border: 1px solid rgba(6, 182, 212, 0.35);",
      "}",
      "a.homeverse:hover { background: rgba(6, 182, 212, 0.25); }",
      "button.toggle {",
      "  display: inline-flex; align-items: center; justify-content: center;",
      "  width: 22px; height: 22px; border-radius: 9999px;",
      "  border: none; background: rgba(255, 255, 255, 0.08);",
      "  color: #a1a1aa; cursor: pointer; font-size: 12px; font-family: inherit;",
      "}",
      "button.toggle:hover { background: rgba(255, 255, 255, 0.16); color: #ffffff; }",
      ".orb {",
      "  position: relative; z-index: 2147483001;",
      "  display: none; align-items: center; justify-content: center;",
      "  width: 34px; height: 34px; border-radius: 9999px;",
      "  background: rgba(9, 9, 11, 0.9);",
      "  border: 1px solid rgba(34, 211, 238, 0.45);",
      "  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5), 0 0 14px rgba(168, 85, 247, 0.3);",
      "  color: #22d3ee; font-weight: 700; font-size: 14px; cursor: pointer;",
      "  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;",
      "}",
      ".collapsed .pill { display: none; }",
      ".collapsed .orb { display: inline-flex; }",
    ].join("\n");

    var wrap = document.createElement("div");

    var pill = document.createElement("div");
    pill.className = "pill";

    var dot = document.createElement("span");
    dot.className = "dot";
    pill.appendChild(dot);

    var portalsLink = document.createElement("a");
    portalsLink.className = "btn portals";
    portalsLink.href = gatewayUrl;
    portalsLink.textContent = "Portals";
    portalsLink.title = "Go to Portals Gateway (itsyouonline.com)";
    pill.appendChild(portalsLink);

    if (homeverseUrl) {
      var hvLink = document.createElement("a");
      hvLink.className = "btn homeverse";
      hvLink.href = homeverseUrl;
      hvLink.textContent = "@" + homeverseHandle;
      hvLink.title = "Go to Homeverse (" + homeverseHandle + ".itsyouonline.com)";
      pill.appendChild(hvLink);
    }

    var ownerLink = document.createElement("a");
    ownerLink.className = "btn owner";
    ownerLink.href = ownerSignInUrl;
    ownerLink.textContent = "Owner Sign In";
    ownerLink.title = "Sign in as Owner to enter your Homeverse";
    pill.appendChild(ownerLink);

    var collapseBtn = document.createElement("button");
    collapseBtn.className = "toggle";
    collapseBtn.type = "button";
    collapseBtn.textContent = "×";
    collapseBtn.title = "Minimize";
    collapseBtn.addEventListener("click", function () {
      wrap.classList.add("collapsed");
    });
    pill.appendChild(collapseBtn);

    var orbBtn = document.createElement("button");
    orbBtn.className = "orb";
    orbBtn.type = "button";
    orbBtn.textContent = "@";
    orbBtn.title = "Portals & Owner Sign In";
    orbBtn.addEventListener("click", function () {
      wrap.classList.remove("collapsed");
    });

    wrap.appendChild(pill);
    wrap.appendChild(orbBtn);
    shadow.appendChild(style);
    shadow.appendChild(wrap);
    document.body.appendChild(hostNode);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
