// ShortTube: one Cloudflare Worker that serves the app UI and the API.
// Needs the secret YT_API_KEY (Settings > Variables and Secrets).
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api") return api(request, env, ctx, url);
    return new Response(PAGE, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  },
};

async function api(request, env, ctx, url) {
  const json = (body, status = 200, extra = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...extra },
    });

  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;

  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoDuration: "short",
    videoEmbeddable: "true",
    safeSearch: "strict",
    maxResults: "25",
    regionCode: "US",
    relevanceLanguage: "en",
    q: (url.searchParams.get("q") || "trending").slice(0, 80) + " #shorts",
    key: env.YT_API_KEY,
  });
  const page = url.searchParams.get("page");
  if (page) params.set("pageToken", page);

  const res = await fetch("https://www.googleapis.com/youtube/v3/search?" + params);
  const data = await res.json();
  if (!res.ok) return json({ error: data.error?.message || "YouTube API error" }, res.status);

  const out = json(
    {
      next: data.nextPageToken || "",
      items: (data.items || []).map((i) => ({
        id: i.id.videoId,
        title: decode(i.snippet.title),
        channel: decode(i.snippet.channelTitle),
        thumb: i.snippet.thumbnails?.high?.url || "",
      })),
    },
    200,
    { "Cache-Control": "public, max-age=3600" }
  );
  ctx.waitUntil(cache.put(request, out.clone()));
  return out;
}

function decode(s) {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>ShortTube</title>
<style>
*{box-sizing:border-box;margin:0}
html,body{height:100%;background:#000;color:#fff;font-family:system-ui,sans-serif}
header{position:fixed;top:0;left:0;right:0;z-index:5;display:flex;gap:10px;padding:10px;background:linear-gradient(#000c,#0000)}
.logo{font-weight:800;align-self:center;color:#ff2d2d}
form{flex:1;display:flex;gap:6px}
input{flex:1;min-width:0;padding:10px 14px;border:0;border-radius:20px;background:#ffffff26;color:#fff;font-size:16px;outline:0}
button{border:0;border-radius:20px;padding:0 14px;background:#ff2d2d;color:#fff;font-weight:600}
#feed{height:100vh;height:100dvh;overflow-y:scroll;scroll-snap-type:y mandatory}
.card{position:relative;height:100vh;height:100dvh;scroll-snap-align:start;scroll-snap-stop:always;background:#000 center/cover no-repeat}
.card iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.info{position:absolute;left:0;right:0;bottom:0;padding:60px 14px 64px;background:linear-gradient(#0000,#000b);pointer-events:none}
.info b{display:block;font-size:15px;margin-bottom:2px}
.info span{font-size:13px;opacity:.8}
#msg{position:fixed;inset:0;display:grid;place-items:center;text-align:center;padding:20px;pointer-events:none;opacity:.85}
</style>
</head>
<body>
<header>
  <span class="logo">ShortTube</span>
  <form id="f"><input id="q" placeholder="Search shorts" autocomplete="off"><button>Go</button></form>
</header>
<div id="feed"></div>
<div id="msg"></div>
<script>
var feed = document.getElementById('feed');
var msg = document.getElementById('msg');
var q = '', next = '', loading = false, done = false, gen = 0;

var io = new IntersectionObserver(function (entries) {
  entries.forEach(function (e) {
    var c = e.target, f = c.querySelector('iframe');
    if (e.isIntersecting) {
      if (!f) {
        f = document.createElement('iframe');
        f.allow = 'autoplay; encrypted-media; picture-in-picture';
        f.allowFullscreen = true;
        var id = encodeURIComponent(c.dataset.id);
        f.src = 'https://www.youtube.com/embed/' + id +
          '?autoplay=1&mute=1&loop=1&playlist=' + id +
          '&playsinline=1&rel=0&modestbranding=1';
        c.prepend(f);
      }
      var i = Array.prototype.indexOf.call(feed.children, c);
      if (i >= feed.children.length - 3) load();
    } else if (f) {
      f.remove();
    }
  });
}, { root: feed, threshold: 0.7 });

function add(v) {
  var c = document.createElement('div');
  c.className = 'card';
  c.dataset.id = v.id;
  if (v.thumb) c.style.backgroundImage = 'url(' + JSON.stringify(v.thumb) + ')';
  var info = document.createElement('div');
  info.className = 'info';
  var t = document.createElement('b');
  t.textContent = v.title;
  var s = document.createElement('span');
  s.textContent = v.channel;
  info.append(t, s);
  c.append(info);
  feed.append(c);
  io.observe(c);
}

function load() {
  if (loading || done) return;
  loading = true;
  var g = gen;
  fetch('/api?q=' + encodeURIComponent(q) + (next ? '&page=' + encodeURIComponent(next) : ''))
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (g !== gen) return;
      if (d.error) { msg.textContent = d.error; return; }
      msg.textContent = '';
      next = d.next;
      if (!next) done = true;
      d.items.forEach(add);
      if (!feed.children.length) msg.textContent = 'No videos found.';
    })
    .catch(function () { if (g === gen) msg.textContent = 'Network error. Try again.'; })
    .finally(function () { if (g === gen) loading = false; });
}

document.getElementById('f').onsubmit = function (e) {
  e.preventDefault();
  q = document.getElementById('q').value.trim();
  gen++; loading = false; done = false; next = '';
  feed.textContent = '';
  msg.textContent = '';
  feed.scrollTop = 0;
  document.activeElement.blur();
  load();
};

load();
</script>
</body>
</html>`;
