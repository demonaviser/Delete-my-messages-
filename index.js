(function () {
  var DELAY = 1500;
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function toast(t) {
    try { vendetta.ui.toasts.showToast(String(t)); }
    catch (e) { try { console.log("[deletemine] " + t); } catch (_) {} }
  }

  var unregister = null;
  var running = false;
  var stop = false;

  function call(fn) {
    return fn().then(function (r) {
      if (r && r.status === 202) return sleep(3000).then(function () { return call(fn); });
      return r;
    }, function (e) {
      var wait = (e && e.body && e.body.retry_after != null) ? e.body.retry_after
        : (e && e.status === 429 ? 2 : null);
      if (wait != null) return sleep(wait * 1000 + 300).then(function () { return call(fn); });
      throw e;
    });
  }

  function run(channelId, guildId) {
    var metro = vendetta.metro;
    var RestAPI = metro.findByProps("getAPIBaseURL", "get", "post");
    var me = metro.findByStoreName("UserStore").getCurrentUser().id;
    var base = guildId ? "/guilds/" + guildId : "/channels/" + channelId;
    var offset = 0;
    var deleted = 0;

    function deleteList(msgs, i, skipped) {
      if (stop || i >= msgs.length) return Promise.resolve(skipped);
      var msg = msgs[i];
      if (msg.type !== 0 && msg.type !== 19) return deleteList(msgs, i + 1, skipped + 1);
      return call(function () {
        return RestAPI.del({ url: "/channels/" + channelId + "/messages/" + msg.id });
      }).then(function () {
        deleted++;
        if (deleted % 10 === 0) toast("Deleted " + deleted + "...");
        return 0;
      }, function () { return 1; }).then(function (failed) {
        return sleep(DELAY).then(function () { return deleteList(msgs, i + 1, skipped + failed); });
      });
    }

    function loop() {
      if (stop) return Promise.resolve();
      var query = { author_id: me, offset: offset, include_nsfw: true };
      if (guildId) query.channel_id = channelId;
      return call(function () {
        return RestAPI.get({ url: base + "/messages/search", query: query });
      }).then(function (r) {
        var groups = (r && r.body && r.body.messages) || [];
        if (!groups.length) return;
        var msgs = [];
        groups.forEach(function (g) {
          (Array.isArray(g) ? g : [g]).forEach(function (x) {
            if (x.hit && x.author && x.author.id === me && x.channel_id === channelId) msgs.push(x);
          });
        });
        return deleteList(msgs, 0, 0).then(function (skipped) {
          offset += skipped;
          if (!msgs.length) offset += 25;
          return loop();
        });
      });
    }

    return loop().then(function () { toast("Done. Deleted " + deleted + " messages."); });
  }

  return {
    onLoad: function () {
      try {
        var reg = vendetta.commands && vendetta.commands.registerCommand;
        if (!reg) { toast("deletemine: commands API missing"); return; }
        unregister = reg({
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
            type: 5
          }],
          execute: function (args, ctx) {
            var ok = args.find(function (a) { return a.name === "confirm"; });
            if (!ok || !ok.value) { toast("Set confirm to true"); return; }
            if (running) { toast("Already running"); return; }
            running = true;
            stop = false;
            toast("Started...");
            var p;
            try { p = run(ctx.channel.id, ctx.guild && ctx.guild.id); }
            catch (e) { p = Promise.reject(e); }
            p.then(null, function (e) {
              toast("Error: " + (e && e.message ? e.message : JSON.stringify(e)));
            }).then(function () { running = false; });
          }
        });
        toast("deletemine loaded, type /deletemine");
      } catch (e) {
        toast("deletemine load error: " + (e && e.message ? e.message : e));
      }
    },
    onUnload: function () {
      stop = true;
      if (unregister) unregister();
    }
  };
})()
