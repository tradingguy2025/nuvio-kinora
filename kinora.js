// kinora.js - Nuvio provider for kinora.lol (Promise chain version)

var KINORA_BASE = "https://kinora.lol";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

var STREAM_HEADERS = {
  "User-Agent": "okhttp/4.12.0",
  "Referer": "https://www.movy.sx/",
  "Origin": "https://www.movy.sx"
};

var STREAM_ENDPOINTS = [
  function (type, id, s, e) {
    return KINORA_BASE + "/api/stream/" + type + "/" + id +
      (type === "tv" ? "?season=" + s + "&episode=" + e : "");
  },
  function (type, id, s, e) {
    return KINORA_BASE + "/api/sources/" + type + "/" + id +
      (type === "tv" ? "?season=" + s + "&episode=" + e : "");
  },
  function (type, id, s, e) {
    return KINORA_BASE + "/api/source/" + type + "/" + id +
      (type === "tv" ? "?season=" + s + "&episode=" + e : "");
  },
  function (type, id, s, e) {
    return KINORA_BASE + "/api/title/" + type + "/" + id + "/streams" +
      (type === "tv" ? "?season=" + s + "&episode=" + e : "");
  }
];

function fetchJSON(url) {
  return fetch(url, {
    headers: {
      "Accept": "application/json",
      "Referer": KINORA_BASE + "/",
      "User-Agent": UA
    }
  }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  });
}

function collectStreams(node, found, seen, depth) {
  depth = depth || 0;
  if (!node || depth > 6) return;

  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      collectStreams(node[i], found, seen, depth + 1);
    }
    return;
  }

  if (typeof node === "string" && (node.startsWith("http") || node.startsWith("/"))) {
    var u = node.startsWith("/") ? KINORA_BASE + node : node;
    if (!seen[u] && !/youtube|\.jpg|\.png|\.css|\.js|trailer|embed/i.test(u)) {
      seen[u] = true;
      found.push({ url: u, quality: "auto", provider: "Kinora" });
    }
    return;
  }

  if (typeof node !== "object") return;

  var direct = node.stream_url || node.url || node.file || node.src || node.link;
  if (typeof direct === "string") {
    var d = direct.startsWith("/") ? KINORA_BASE + direct : direct;
    if (!seen[d] && !/youtube|\.jpg|\.png|\.css|\.js|trailer|embed/i.test(d)) {
      seen[d] = true;
      found.push({
        url: d,
        quality: node.quality || node.label || node.resolution || "auto",
        provider: node.provider || node.server || node.name || "Kinora"
      });
    }
  }

  var keys = ["streams", "sources", "servers", "data", "result", "items", "links"];
  for (var k = 0; k < keys.length; k++) {
    if (node[keys[k]]) {
      collectStreams(node[keys[k]], found, seen, depth + 1);
    }
  }
}

function tryEndpoint(index, type, tmdbId, s, e) {
  if (index >= STREAM_ENDPOINTS.length) {
    return Promise.reject(new Error("No Kinora endpoint matched"));
  }

  var url = STREAM_ENDPOINTS[index](type, tmdbId, s, e);

  return fetchJSON(url)
    .then(function (data) {
      var found = [];
      collectStreams(data, found, {}, 0);
      if (!found.length) {
        throw new Error("No streams in response");
      }
      return found.map(function (stream) {
        return {
          name: "Kinora",
          title: stream.provider + " · " + stream.quality,
          url: stream.url,
          quality: String(stream.quality),
          behaviorHints: {
            notWebReady: true,
            proxyHeaders: {
              request: STREAM_HEADERS
            }
          }
        };
      });
    })
    .catch(function (err) {
      console.log("[Kinora] endpoint failed:", url, err.message);
      return tryEndpoint(index + 1, type, tmdbId, s, e);
    });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var type = mediaType === "tv" ? "tv" : "movie";
  var s = Number(season) || 1;
  var e = Number(episode) || 1;

  console.log("[Kinora] getStreams", type, tmdbId, s, e);

  return tryEndpoint(0, type, tmdbId, s, e)
    .then(function (streams) {
      console.log("[Kinora] returning", streams.length, "streams");
      return streams;
    })
    .catch(function (err) {
      console.error("[Kinora] failed:", err.message);
      return [];
    });
}

module.exports = { getStreams };
