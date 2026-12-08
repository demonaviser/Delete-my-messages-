(function () {
  const { findByProps, findByStoreName } = vendetta.metro;
  const showToast = (t) => {
    try { vendetta.ui.toasts.showToast(String(t)); } catch (e) { console.log("[deletemine] " + t); }
  };

  const DELAY = 1500; /* ms between deletes, keep it high */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let unregister;
  let running = false;
  let stop = false;

  async function call(fn) {
    for (;;) {
      try {
        const r = await fn();
        if (r && r.status === 202) { await sleep(3000); continue; }
        return r;
      } catch (e) {
        const wait = e && e.body && e.body.retry_after != null
          ? e.body.retry_after
          : (e && e.status === 429 ? 2 : null);
        if (wait != null) { await sleep(wait * 1000 + 300); continue; }
        throw e;
      }
    }
  }

  async function run(channelId, guildId) {
    const RestAPI = findByProps("getAPIBaseURL", "get", "post");
    const UserStore = findByStoreName("UserStore");
    const me = UserStore.getCurrentUser().id;
    const base = guildId ? "/guilds/" + guildId : "/channels/" + channelId;
    let offset = 0, deleted = 0;

    while (!stop) {
      const query = { author_id: me, offset: offset, include_nsfw: true };
      if (guildId) query.channel_id = channelId;
      const r = await call(() => RestAPI.get({ url: base + "/messages/search", query }));
      const groups = (r.body && r.body.messages) || [];
      if (!groups.length) break;

      const msgs = groups.flat().filter(
        (m) => m.hit && m.author.id === me && m.channel_id === channelId
      );
      let skipped = 0;
      for (const m of msgs) {
        if (stop) break;
        if (m.type !== 0 && m.type !== 19) { skipped++; continue; }
        try {
          await call(() => RestAPI.del({ url: "/channels/" + channelId + "/messages/" + m.id }));
          deleted++;
          if (deleted % 10 === 0) showToast("Deleted " + deleted + "...");
        } catch (e) { skipped++; }
        await sleep(DELAY);
      }
      offset += skipped;
      if (!msgs.length) offset += 25;
    }
    showToast("Done. Deleted " + deleted + " messages.");
  }

  return {
    onLoad() {
      try {
      const registerCommand = vendetta.commands && vendetta.commands.registerCommand;
      if (!registerCommand) { showToast("deletemine: commands API missing"); return; }
      unregister = registerCommand({
        name: "deletemine",
        displayName: "deletemine",
        description: "Delete all your messages in this channel",
        displayDescription: "Delete all your messages in this channel",
        applicationId: "-1",
        inputType: 1,
        type: 1,
        options: [{
          name: "confirm",
          displayName: "confirm",
          description: "Set to true to confirm (cannot be undone)",
          displayDescription: "Set to true to confirm (cannot be undone)",
          required: true,
          type: 5,
        }],
        execute: async (args, ctx) => {
          const ok = args.find((a) => a.name === "confirm");
          if (!ok || !ok.value) return showToast("Set confirm to true");
          if (running) return showToast("Already running");
          running = true; stop = false;
          showToast("Started...");
          try {
            await run(ctx.channel.id, ctx.guild && ctx.guild.id);
          } catch (e) {
            showToast("Error: " + (e && e.message ? e.message : "failed"));
          }
          running = false;
        },
      });
      showToast("deletemine loaded, type /deletemine");
      } catch (e) {
        showToast("deletemine load error: " + (e && e.message ? e.message : e));
        console.log("[deletemine]", e);
      }
    },
    onUnload() {
      stop = true;
      if (unregister) unregister();
    },
  };
})()
