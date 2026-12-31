// kinora.js - Nuvio provider for kinora.lol
// Uses the real API endpoint found by the user

var KINORA_API = "https://kinora.lol/api/ev";

// These headers worked for the moon.goldenkite.top CDN before.
// We keep them here, as they might be needed for the Kinora API too.
var API_HEADERS = {
  "Accept": "application/json",
  "Referer": "https://kinora.lol/",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
};

// The headers needed for the final video CDN
var STREAM_HEADERS = {
  "User-Agent": "okhttp/4.12.0",
  "Referer": "https://www.movy.sx/",
  "Origin": "https://www.movy.sx"
};

// We don't know the exact parameters Kinora needs, so we try a few common patterns.
// The plugin will test these one by one until it finds a working one.
function buildApiUrl(tmdbId, mediaType, season, episode) {
  var base = KINORA_API;
  var type = mediaType === "tv" ? "tv" : "movie";
  var s = season || 1;
  var e = episode || 1;

  // Pattern 1: Query parameters for TMDB ID and type
  if (mediaType === "movie") {
    return base + "?tmdb=" + tmdbId + "&type=movie";
  } else {
    return base + "?tmdb=" + tmdbId + "&type=tv&season=" + s + "&episode=" + e;
  }
}

// A helper to try different URL patterns
function tryFetch(url) {
  console.log("[Kinora] Trying API URL: " + url);
  return fetch(url, { headers: API_HEADERS })
    .then(function (res) {
      if (!res.ok) {
        throw new Error("HTTP " + res.status);
      }
      return res.json();
    });
}

// This function searches through the JSON response for anything that looks like a stream URL.
function findStreamsInJson(node, found, seen, depth) {
  depth = depth || 0;
  if (!node || depth > 8) return;

  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      findStreamsInJson(node[i], found, seen, depth + 1);
    }
    return;
  }

  if (typeof node === "string" && (node.startsWith("http") || node.startsWith("/"))) {
    var url = node.startsWith("/") ? "https://kinora.lol" + node : node;
    if (!seen[url] && !/youtube|\.jpg|\.png|\.css|\.js|trailer|embed/i.test(url)) {
      seen[url] = true;
      found.push({ url: url, quality: "auto", provider: "Kinora" });
    }
    return;
  }

  if (typeof node !== "object") return;

  // Look for common field names that might contain the stream URL
  var direct = node.stream_url || node.url || node.file || node.src || node.link || node.playlist;
  if (typeof direct === "string") {
    var d = direct.startsWith("/") ? "https://kinora.lol" + direct : direct;
    if (!seen[d] && !/youtube|\.jpg|\.png|\.css|\.js|trailer|embed/i.test(d)) {
      seen[d] = true;
      found.push({
        url: d,
        quality: node.quality || node.label || node.resolution || "auto",
        provider: node.provider || node.server || node.name || "Kinora"
      });
    }
  }

  // Recursively search through all keys
  for (var key in node) {
    if (Object.prototype.hasOwnProperty.call(node, key)) {
      findStreamsInJson(node[key], found, seen, depth + 1);
    }
  }
}

function getStreams(tmdbId, mediaType, season, episode) {
  var apiUrl = buildApiUrl(tmdbId, mediaType, season, episode);

  return tryFetch(apiUrl)
    .then(function (data) {
      var found = [];
      findStreamsInJson(data, found, {}, 0);

      if (found.length === 0) {
        console.log("[Kinora] API responded but no streams were found in the data.");
        return [];
      }

      console.log("[Kinora] Found " + found.length + " streams.");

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
      console.error("[Kinora] API fetch failed: " + err.message);
      // If the first pattern fails, we could try another one here.
      // For now, just return an empty list.
      return [];
    });
}

module.exports = { getStreams };
