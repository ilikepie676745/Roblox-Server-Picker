// Step 1: a "Join random server" button on game pages.
(() => {
  const match = location.pathname.match(/\/games\/(\d+)/);
  const placeId = match ? Number(match[1]) : 0;

  // Saved in this browser only.
  const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem("sp-" + key)) ?? fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem("sp-" + key, JSON.stringify(value)); } catch {} };

  async function getJson(url, options = {}) {
    const response = await fetch(url, { credentials: "include", ...options });
    if (!response.ok) throw new Error(`Roblox said ${response.status}`);
    return response.json();
  }

  // Server ids your friends are in (only friends Roblox lets you see).
  async function friendServers() {
    const me = document.querySelector('meta[name="user-data"]')?.dataset.userid;
    if (!me) throw new Error("Couldn't check friends");
    const ids = (await getJson(`https://friends.roblox.com/v1/users/${me}/friends`)).data.map(f => f.id);
    const found = new Set();
    let token = document.querySelector('meta[name="csrf-token"]')?.dataset.token || "";
    for (let i = 0; i < ids.length; i += 50) {
      const send = () => fetch("https://presence.roblox.com/v1/presence/users", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", "x-csrf-token": token },
        body: JSON.stringify({ userIds: ids.slice(i, i + 50) })
      });
      let response = await send();
      if (response.status === 403 && response.headers.get("x-csrf-token")) {
        token = response.headers.get("x-csrf-token");
        response = await send();
      }
      if (!response.ok) throw new Error("Couldn't check friends");
      for (const user of (await response.json()).userPresences) if (user.gameId) found.add(user.gameId);
    }
    return found;
  }

  // Returns a test for whether a server is OK to join.
  async function serverFilter() {
    const blocked = load("avoidFriends", false) ? await friendServers() : new Set();
    if (load("noRepeat", false)) load("recent-" + placeId, []).forEach(id => blocked.add(id));
    return s => s.playing < s.maxPlayers && !blocked.has(s.id);
  }

  function join(id) {
    const recent = load("recent-" + placeId, []).filter(x => x !== id);
    save("recent-" + placeId, [id, ...recent].slice(0, 20));
    window.Roblox.GameLauncher.joinGameInstance(placeId, id);
  }

  const button = document.createElement("button");
  const idle = "Join random server";
  button.textContent = idle;
  button.style.cssText = "display:block;width:100%;margin-top:8px;padding:10px;border:0;border-radius:8px;background:#335fff;color:#fff;font-weight:600;cursor:pointer";

  button.onclick = async () => {
    button.disabled = true;
    button.textContent = "Finding a server...";
    try {
      const url = `https://games.roblox.com/v1/games/${placeId}/servers/Public?limit=50&excludeFullGames=true`;
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) throw new Error(`Roblox said ${response.status}`);
      const servers = (await response.json()).data.filter(await serverFilter());
      if (!servers.length) throw new Error("No open servers found");
      const server = servers[Math.floor(Math.random() * servers.length)];
      console.log("[Server Picker] joining", server.id, `${server.playing}/${server.maxPlayers}`);
      join(server.id);
      button.textContent = `Joining ${server.playing}/${server.maxPlayers}`;
    } catch (error) {
      console.error("[Server Picker]", error);
      button.textContent = error.message;
    }
    setTimeout(() => { button.textContent = idle; button.disabled = false; }, 4000);
  };

  // Step 2: join the server closest to a chosen number of people.
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;margin-top:8px";
  const input = document.createElement("input");
  input.type = "number";
  input.min = "1";
  input.placeholder = "People";
  input.setAttribute("aria-label", "How many people you want in the server");
  input.style.cssText = "width:90px;padding:8px;border:1px solid #888;border-radius:8px;background:#fff;color:#000";
  const pick = document.createElement("button");
  const pickIdle = "Join this size";
  pick.textContent = pickIdle;
  pick.style.cssText = "flex:1;padding:10px;border:0;border-radius:8px;background:#335fff;color:#fff;font-weight:600;cursor:pointer";
  row.append(input, pick);

  pick.onclick = async () => {
    const wanted = Number(input.value);
    if (!Number.isInteger(wanted) || wanted < 1) { input.focus(); return; }
    pick.disabled = true;
    pick.textContent = "Searching...";
    try {
      const allowed = await serverFilter();
      let best, cursor = "", order = "Asc"; // Asc = emptiest first
      // At most 3 pages, so Roblox is less likely to rate limit you.
      for (let page = 0; page < 3; page++) {
        const url = `https://games.roblox.com/v1/games/${placeId}/servers/Public?limit=100&sortOrder=${order}&excludeFullGames=true&cursor=${encodeURIComponent(cursor)}`;
        const response = await fetch(url, { credentials: "include" });
        if (!response.ok) { if (best) break; throw new Error(`Roblox said ${response.status}`); }
        const body = await response.json();
        for (const s of body.data) {
          if (!allowed(s)) continue;
          if (!best || Math.abs(s.playing - wanted) < Math.abs(best.playing - wanted)) best = s;
        }
        // Big number wanted: start over from the fullest servers instead.
        if (page === 0 && order === "Asc" && best && wanted > best.maxPlayers / 2) {
          order = "Desc"; cursor = ""; best = undefined; page = -1;
          continue;
        }
        cursor = body.nextPageCursor;
        if (!cursor || best?.playing === wanted) break;
      }
      if (!best) throw new Error("No open servers found");
      join(best.id);
      pick.textContent = `Joining ${best.playing}/${best.maxPlayers}`;
    } catch (error) {
      console.error("[Server Picker]", error);
      pick.textContent = error.message;
    }
    setTimeout(() => { pick.textContent = pickIdle; pick.disabled = false; }, 4000);
  };

  // Bigger Play and random buttons.
  const style = document.createElement("style");
  style.textContent = "#game-details-play-button-container button{min-height:72px}";
  document.head.append(style);
  button.style.cssText += ";min-height:64px;font-size:20px";
  row.style.cssText += ";align-items:center;max-width:360px;margin-bottom:8px";

  // Remember your number, and add the rejoin button.
  input.value = load("size", "");
  input.oninput = () => save("size", input.value);
  const rejoin = document.createElement("button");
  rejoin.textContent = "Rejoin last server";
  rejoin.style.cssText = "padding:10px;border:1px solid #888;border-radius:8px;background:transparent;color:inherit;font-weight:600;cursor:pointer";
  rejoin.onclick = () => {
    const last = load("recent-" + placeId, [])[0];
    if (last) return join(last);
    rejoin.textContent = "Nothing to rejoin yet";
    setTimeout(() => { rejoin.textContent = "Rejoin last server"; }, 3000);
  };
  row.append(rejoin);
  row.style.cssText += ";flex-wrap:wrap";

  // Switches inside Roblox's gear menu, clearly labeled as the extension's.
  function addSwitches() {
    const menu = document.querySelector("#settings-popover-menu");
    if (!menu || menu.querySelector("#sp-settings")) return;
    const box = document.createElement("li");
    box.id = "sp-settings";
    box.style.cssText = "border-top:2px solid #335fff;margin-top:6px;padding:8px 12px";
    box.onclick = event => event.stopPropagation();
    const title = document.createElement("strong");
    title.textContent = "Server Picker (extension)";
    box.append(title);
    for (const [key, text] of [["avoidFriends", "Avoid friends"], ["noRepeat", "Don't repeat servers"]]) {
      const label = document.createElement("label");
      label.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:8px;cursor:pointer";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.style.cssText = "width:16px;height:16px;margin:0";
      check.checked = load(key, false);
      check.onchange = () => save(key, check.checked);
      label.append(check, text);
      box.append(label);
    }
    menu.append(box);
  }

  // Roblox loads and redraws parts of the page late, so keep checking.
  setInterval(() => {
    addSwitches();
    if (!placeId) return;
    const play = document.querySelector("#game-details-play-button-container");
    if (play && !button.isConnected) play.after(button);

    // Size picker goes with the server sort options in the Servers tab.
    if (row.isConnected) return;
    const list = document.querySelector("#rbx-public-running-games");
    if (!list) return;
    const options = list.querySelector(".server-list-options");
    if (options) options.after(row);
    else list.prepend(row);
  }, 500);
})();
