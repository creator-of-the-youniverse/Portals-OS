/**
 * public/youniverse-bridge.js
 *
 * Universal 1-line Sovereign Bridge + Ambient Atom FlowingLight Orb for standalone
 * *.itsyouonline.com apps (e.g., clubyouniverse.itsyouonline.com, books.itsyouonline.com,
 * or any Google AI Studio -> GitHub -> Vercel app).
 *
 * Usage in any standalone app's index.html:
 *   <script src="https://itsyouonline.com/youniverse-bridge.js" defer></script>
 * Optional attributes:
 *   data-homeverse="<fallback>"   -> optional fallback if DB lookup is offline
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

  var fallbackHandle =
    (scriptEl && scriptEl.getAttribute("data-homeverse")) || "";
  fallbackHandle = fallbackHandle.trim().toLowerCase().replace(/^@+/, "");

  var defaultCorner =
    (scriptEl && scriptEl.getAttribute("data-position")) || "top-right";

  var host = ((window.location && window.location.hostname) || "").toLowerCase();
  var subdomainMatch = host.match(/^([a-z0-9-]+)\.itsyouonline\.com$/);
  var currentSubdomain = subdomainMatch ? subdomainMatch[1] : "";

  var ORB_SIZE = 44;
  var MARGIN = 10;
  var POS_STORAGE_KEY = "youniverse_bridge_pos_v2:" + (host || "standalone");

  var ownerSignInUrl =
    gatewayUrl +
    "/?owner_login=1" +
    (currentSubdomain
      ? "&from=" + encodeURIComponent(currentSubdomain)
      : "");

  function clampCoords(x, y) {
    var vw = window.innerWidth || 390;
    var vh = window.innerHeight || 844;
    var maxX = Math.max(MARGIN, vw - ORB_SIZE - MARGIN);
    var maxY = Math.max(MARGIN, vh - ORB_SIZE - MARGIN);
    return {
      x: Math.min(Math.max(MARGIN, Math.round(x)), maxX),
      y: Math.min(Math.max(MARGIN, Math.round(y)), maxY),
    };
  }

  function getDefaultCoords() {
    var vw = window.innerWidth || 390;
    var vh = window.innerHeight || 844;
    var x = vw - ORB_SIZE - 14;
    var y = 16;
    if (defaultCorner === "top-left") {
      x = 14;
      y = 16;
    } else if (defaultCorner === "bottom-left") {
      x = 14;
      y = vh - ORB_SIZE - 16;
    } else if (defaultCorner === "bottom-right") {
      x = vw - ORB_SIZE - 14;
      y = vh - ORB_SIZE - 16;
    }
    return clampCoords(x, y);
  }

  function loadSavedCoords() {
    try {
      var raw = window.localStorage.getItem(POS_STORAGE_KEY);
      if (!raw) return getDefaultCoords();
      var parsed = JSON.parse(raw);
      if (typeof parsed.x === "number" && typeof parsed.y === "number") {
        return clampCoords(parsed.x, parsed.y);
      }
    } catch (e) {
      // Ignore storage errors
    }
    return getDefaultCoords();
  }

  function saveCoords(pos) {
    try {
      window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos));
    } catch (e) {
      // Ignore storage errors
    }
  }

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
    window.addEventListener(
      "touchmove",
      function (e) {
        if (e.touches && e.touches[0]) {
          mouse.x = e.touches[0].clientX;
          mouse.y = e.touches[0].clientY;
        }
      },
      { passive: true }
    );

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

    var coords = loadSavedCoords();
    var isOpen = false;
    var pointerInside = false;
    var closeGraceTimer = null;
    var inactivityTimer = null;
    var suppressNextClick = false;

    var hostNode = document.createElement("div");
    hostNode.id = "youniverse-sovereign-bridge";

    function applyHostPosition() {
      hostNode.setAttribute(
        "style",
        "position: fixed; left: " +
          coords.x +
          "px; top: " +
          coords.y +
          "px; width: " +
          ORB_SIZE +
          "px; height: " +
          ORB_SIZE +
          "px; z-index: 2147483000;"
      );
    }
    applyHostPosition();

    var shadow = hostNode.attachShadow({ mode: "open" });
    startAmbientAtomOrb(shadow);

    var style = document.createElement("style");
    style.textContent = [
      ":host { all: initial; }",
      "* { box-sizing: border-box; }",
      ".wrap { position: relative; width: 44px; height: 44px; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }",
      ".orb {",
      "  position: relative; z-index: 2147483002;",
      "  display: inline-flex; align-items: center; justify-content: center;",
      "  width: 44px; height: 44px; border-radius: 9999px;",
      "  background: radial-gradient(circle at 30% 30%, rgba(34,211,238,0.22), rgba(9,9,11,0.94) 70%);",
      "  border: 1px solid rgba(34, 211, 238, 0.55);",
      "  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.55), 0 0 18px rgba(168, 85, 247, 0.35);",
      "  color: #67e8f9; font-weight: 800; font-size: 16px; cursor: grab;",
      "  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;",
      "  touch-action: none; user-select: none; -webkit-user-select: none;",
      "  transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;",
      "}",
      ".orb:active { cursor: grabbing; transform: scale(0.95); }",
      ".wrap.open .orb { border-color: rgba(168, 85, 247, 0.85); box-shadow: 0 8px 30px rgba(0,0,0,0.65), 0 0 24px rgba(34,211,238,0.5); }",
      ".popout {",
      "  position: absolute; z-index: 2147483003;",
      "  width: min(248px, calc(100vw - 24px));",
      "  border-radius: 16px; padding: 8px;",
      "  background: rgba(9, 9, 11, 0.94);",
      "  border: 1px solid rgba(168, 85, 247, 0.38);",
      "  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.7), 0 0 28px rgba(6, 182, 212, 0.18);",
      "  backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);",
      "  display: none; flex-direction: column; gap: 6px;",
      "}",
      ".wrap.open .popout { display: flex; animation: ybFadeIn 0.16s ease-out; }",
      "@keyframes ybFadeIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }",
      ".grip {",
      "  display: flex; align-items: center; justify-content: space-between; gap: 8px;",
      "  padding: 4px 8px 6px; border-bottom: 1px solid rgba(255,255,255,0.08);",
      "  cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none;",
      "}",
      ".grip:active { cursor: grabbing; }",
      ".grip-label { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: #a1a1aa; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".grip-dots { font-size: 11px; color: #71717a; letter-spacing: 2px; flex: none; }",
      ".row {",
      "  display: flex; align-items: center; justify-content: space-between; gap: 10px;",
      "  min-height: 44px; padding: 8px 10px; border-radius: 12px;",
      "  text-decoration: none; transition: background 0.15s ease, border-color 0.15s ease;",
      "  border: 1px solid rgba(255, 255, 255, 0.08); background: rgba(255, 255, 255, 0.04);",
      "}",
      ".row:hover { background: rgba(255, 255, 255, 0.1); }",
      ".row.hidden { display: none; }",
      ".row-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }",
      ".row-title { font-size: 12px; font-weight: 700; color: #f4f4f5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".row-sub { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #a1a1aa; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".row-arrow { font-size: 12px; color: #71717a; flex: none; }",
      ".row.homeverse { border-color: rgba(6, 182, 212, 0.35); background: rgba(6, 182, 212, 0.12); }",
      ".row.homeverse .row-title { color: #a5f3fc; }",
      ".row.owner { border-color: rgba(168, 85, 247, 0.45); background: linear-gradient(90deg, rgba(34,211,238,0.18), rgba(168,85,247,0.22)); }",
      ".row.owner .row-title { color: #ffffff; }",
    ].join("\n");

    var wrap = document.createElement("div");
    wrap.className = "wrap";

    var popout = document.createElement("div");
    popout.className = "popout";

    function updatePopoutDirection() {
      var vw = window.innerWidth || 390;
      var vh = window.innerHeight || 844;
      var centerX = coords.x + ORB_SIZE / 2;
      var centerY = coords.y + ORB_SIZE / 2;
      if (centerX >= vw / 2) {
        popout.style.right = "0px";
        popout.style.left = "auto";
      } else {
        popout.style.left = "0px";
        popout.style.right = "auto";
      }
      if (centerY >= vh / 2) {
        popout.style.bottom = ORB_SIZE + 8 + "px";
        popout.style.top = "auto";
      } else {
        popout.style.top = ORB_SIZE + 8 + "px";
        popout.style.bottom = "auto";
      }
    }

    function clearTimers() {
      if (closeGraceTimer) {
        window.clearTimeout(closeGraceTimer);
        closeGraceTimer = null;
      }
      if (inactivityTimer) {
        window.clearTimeout(inactivityTimer);
        inactivityTimer = null;
      }
    }

    function resetInactivityTimer() {
      if (inactivityTimer) {
        window.clearTimeout(inactivityTimer);
        inactivityTimer = null;
      }
      if (!isOpen || pointerInside) return;
      inactivityTimer = window.setTimeout(function () {
        closePopout();
      }, 4500);
    }

    function openPopout() {
      clearTimers();
      updatePopoutDirection();
      isOpen = true;
      wrap.classList.add("open");
      resetInactivityTimer();
    }

    function closePopout() {
      clearTimers();
      isOpen = false;
      wrap.classList.remove("open");
    }

    function scheduleMousePopIn() {
      if (closeGraceTimer) window.clearTimeout(closeGraceTimer);
      closeGraceTimer = window.setTimeout(function () {
        if (!pointerInside) closePopout();
      }, 380);
    }

    // Popout grip bar (also draggable on touch & mouse)
    var grip = document.createElement("div");
    grip.className = "grip";
    var gripLabel = document.createElement("span");
    gripLabel.className = "grip-label";
    gripLabel.textContent = currentSubdomain ? "@" + currentSubdomain : "itsyouonline";
    var gripDots = document.createElement("span");
    gripDots.className = "grip-dots";
    gripDots.textContent = "⋮⋮";
    grip.appendChild(gripLabel);
    grip.appendChild(gripDots);
    popout.appendChild(grip);

    function makeRow(cls, href, title, sub) {
      var a = document.createElement("a");
      a.className = "row " + cls;
      a.href = href;
      var main = document.createElement("div");
      main.className = "row-main";
      var t = document.createElement("span");
      t.className = "row-title";
      t.textContent = title;
      var s = document.createElement("span");
      s.className = "row-sub";
      s.textContent = sub;
      var arrow = document.createElement("span");
      arrow.className = "row-arrow";
      arrow.textContent = "↗";
      main.appendChild(t);
      main.appendChild(s);
      a.appendChild(main);
      a.appendChild(arrow);
      return { el: a, titleEl: t, subEl: s };
    }

    function applyOwnerHomeverse(handle, displayName) {
      var clean = String(handle || "").trim().toLowerCase().replace(/^@+/, "");
      if (!clean) return;
      var niceName = String(displayName || "").trim();
      var title = niceName && niceName.toLowerCase() !== clean ? niceName : "@" + clean;
      hvRow.el.href = "https://" + clean + ".itsyouonline.com/?view=public";
      hvRow.titleEl.textContent = title;
      hvRow.subEl.textContent = "@" + clean + " · Public Homeverse";
      hvRow.el.classList.remove("hidden");
    }

    // 1. Dynamic Owner's Public Homeverse
    var hvRow = makeRow(
      "homeverse hidden",
      fallbackHandle ? "https://" + fallbackHandle + ".itsyouonline.com/?view=public" : gatewayUrl,
      fallbackHandle ? "@" + fallbackHandle : "Owner Homeverse",
      fallbackHandle ? "@" + fallbackHandle + " · Public Homeverse" : "Public Homeverse"
    );
    if (fallbackHandle) {
      applyOwnerHomeverse(fallbackHandle, "");
    }
    popout.appendChild(hvRow.el);

    // 2. Owner Face Login for the Youniverse they are currently in
    var ownerRow = makeRow(
      "owner",
      ownerSignInUrl,
      "Owner Sign In",
      currentSubdomain ? "Owner face · @" + currentSubdomain : "Enter Owner Homeverse"
    );
    popout.appendChild(ownerRow.el);

    // 3. Portals Gateway
    var portalsRow = makeRow("portals", gatewayUrl, "Portals", "itsyouonline.com");
    popout.appendChild(portalsRow.el);

    // Orb trigger button
    var orbBtn = document.createElement("button");
    orbBtn.className = "orb";
    orbBtn.type = "button";
    orbBtn.textContent = "@";
    orbBtn.setAttribute("aria-label", "Youniverse Bridge");
    orbBtn.title = "Drag to move · Tap for Homeverse, Owner Sign In & Portals";

    function attachDraggable(handleEl) {
      var dragState = null;

      handleEl.addEventListener("pointerdown", function (e) {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        dragState = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          originX: coords.x,
          originY: coords.y,
          moved: false,
        };
        try {
          handleEl.setPointerCapture(e.pointerId);
        } catch (err) {
          // Ignore capture failures
        }
      });

      handleEl.addEventListener("pointermove", function (e) {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        var dx = e.clientX - dragState.startX;
        var dy = e.clientY - dragState.startY;
        if (!dragState.moved && Math.hypot(dx, dy) >= 6) {
          dragState.moved = true;
          clearTimers();
        }
        if (dragState.moved) {
          coords = clampCoords(dragState.originX + dx, dragState.originY + dy);
          applyHostPosition();
          if (isOpen) updatePopoutDirection();
        }
      });

      function endDrag(e) {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        if (dragState.moved) {
          suppressNextClick = true;
          saveCoords(coords);
          if (isOpen) resetInactivityTimer();
          window.setTimeout(function () {
            suppressNextClick = false;
          }, 80);
        }
        dragState = null;
      }

      handleEl.addEventListener("pointerup", endDrag);
      handleEl.addEventListener("pointercancel", endDrag);
    }

    attachDraggable(orbBtn);
    attachDraggable(grip);

    orbBtn.addEventListener("click", function () {
      if (suppressNextClick) return;
      if (isOpen) {
        closePopout();
      } else {
        openPopout();
      }
    });

    // Desktop hover pop-out & auto pop-in
    wrap.addEventListener("pointerenter", function (e) {
      if (e.pointerType !== "mouse") return;
      pointerInside = true;
      clearTimers();
      openPopout();
    });

    wrap.addEventListener("pointerleave", function (e) {
      if (e.pointerType !== "mouse") return;
      pointerInside = false;
      scheduleMousePopIn();
    });

    popout.addEventListener("pointerdown", function () {
      resetInactivityTimer();
    });

    // Auto pop-in on outside tap, scroll, or Escape
    document.addEventListener(
      "pointerdown",
      function (e) {
        if (!isOpen) return;
        var path = typeof e.composedPath === "function" ? e.composedPath() : [];
        if (path.indexOf(hostNode) !== -1 || hostNode.contains(e.target)) return;
        closePopout();
      },
      true
    );

    window.addEventListener(
      "scroll",
      function () {
        if (isOpen) closePopout();
      },
      { passive: true }
    );

    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && isOpen) closePopout();
    });

    window.addEventListener("resize", function () {
      coords = clampCoords(coords.x, coords.y);
      applyHostPosition();
      if (isOpen) updatePopoutDirection();
    });

    wrap.appendChild(orbBtn);
    wrap.appendChild(popout);
    shadow.appendChild(style);
    shadow.appendChild(wrap);
    document.body.appendChild(hostNode);

    // Dynamically resolve whoever owns this Youniverse
    if (currentSubdomain && typeof window.fetch === "function") {
      window
        .fetch(
          gatewayUrl + "/api/youniverse/" + encodeURIComponent(currentSubdomain) + "/public"
        )
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (data) {
          if (!data || !data.success) return;
          var hv = data.ownerHomeverse || data.youniverse;
          if (hv && hv.handle) {
            applyOwnerHomeverse(hv.handle, hv.displayName);
          }
        })
        .catch(function () {
          // Keep optional fallback if offline
        });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
