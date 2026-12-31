// kinora.js - Final Nuvio provider using api.wecollege.net
// Handles seed fetching, source decryption ("mvm1"), and stream parsing

var DB_BASE = "https://db.wecollege.net";
var API_BASE = "https://api.wecollege.net";

// The video CDN requires this specific Referer to play
var STREAM_HEADERS = {
  "Referer": "https://www.vidy.st/",
  "User-Agent": "okhttp/4.12.0"
};

// Headers for talking to the API itself
var API_HEADERS = {
  "Origin": "https://www.vidy.st",
  "Referer": "https://www.vidy.st/",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
};

// ---- Decryption logic (ported from working plugins) ----
function cipherInit(seed) {
  var state = new Uint32Array(4);
  var s = String(seed);
  for (var i = 0; i < s.length; i++) {
    state[i % 4] = (state[i % 4] * 31 + s.charCodeAt(i)) >>> 0;
  }
  return state;
}

function cipherStep(state) {
  state[0] = (state[0] + 0x9E3779B9) >>> 0;
  var t = state[0] ^ (state[0] >>> 16);
  t = (t * 0x85EBCA6B) >>> 0;
  t = t ^ (t >>> 13);
  t = (t * 0xC2B2AE35) >>> 0;
  t = t ^ (t >>> 16);
  return t;
}

function decryptPayload(encryptedBase64, seed) {
  // 1. Base64URL decode
  var b64 = encryptedBase64.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  
  var binary = atob(b64);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  // 2. XOR with keystream generated from seed
  var state = cipherInit(seed);
  var out = new Uint8Array(bytes.length);
  for (var j = 0; j < bytes.length; j++) {
    var keyByte = cipherStep(state) & 0xFF;
    out[j] = bytes[j] ^ keyByte;
  }

  // 3. Convert to string and strip "mvm1" prefix
  var text = "";
  for (var k = 0; k < out.length; k++) {
    text += String.fromCharCode(out[k]);
  }
  if (text.startsWith("mvm1")) {
    text = text.slice(4);
  }
  return text;
}
// ---- End decryption logic ----

function fetchJSON(url, headers) {
  return fetch(url, { headers: headers || API_HEADERS })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
      return res.json();
    });
}

function fetchText(url, headers) {
  return fetch(url, { headers: headers || API_HEADERS })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
      return res.text();
    });
}

// Step 1: Get movie/TV metadata from the free TMDB mirror
function getMetadata(tmdbId, mediaType) {
  var type = mediaType === "tv" ? "tv" : "movie";
  var url = DB_BASE + "/3/" + type + "/" + tmdbId +
    "?append_to_response=external_ids&language=en";

  return fetchJSON(url).then(function (data) {
    var title = data.title || data.name || "";
    var year = (data.release_date || data.first_air_date || "").slice(0, 4);
    var imdbId = (data.external_ids && data.external_ids.imdb_id) || "";
    var totalSeasons = data.number_of_seasons || 1;
    return { title: title, year: year, imdbId: imdbId, totalSeasons: totalSeasons };
  });
}

// Step 2: Get a temporary seed from the API
function getSeed(tmdbId) {
  var url = API_BASE + "/seed?mediaId=" + tmdbId;
  return fetchJSON(url).then(function (data) {
    return data.seed;
  });
}

// Step 3: Ask the "miami" server for sources using the seed
function getSourcesFromServer(server, meta, tmdbId, mediaType, season, episode, seed) {
  var type = mediaType === "tv" ? "tv" : "movie";
  // Title is URL-encoded twice, as required by the API
  var encodedTitle = encodeURIComponent(encodeURIComponent(meta.title));

  var url = API_BASE + "/" + server + "/sources" +
    "?title=" + encodedTitle +
    "&mediaType=" + type +
    "&year=" + encodeURIComponent(meta.year || "") +
    "&totalSeasons=" + meta.totalSeasons +
    "&episodeId=" + (episode || 1) +
    "&seasonId=" + (season || 1) +
    "&tmdbId=" + tmdbId +
    "&imdbId=" + encodeURIComponent(meta.imdbId || "") +
    "&enc=2" +
    "&seed=" + encodeURIComponent(seed);

  console.log("[Kinora] Fetching sources from:", url);
  return fetchText(url).then(function (encryptedText) {
    console.log("[Kinora] Received encrypted payload, length:", encryptedText.length);
    var decrypted = decryptPayload(encryptedText, seed);
    console.log("[Kinora] Decrypted payload:", decrypted.substring(0, 200));
    return JSON.parse(decrypted);
  });
}

// Step 4: Extract playable URLs from the decrypted JSON
function extractStreams(data) {
  var streams = [];
  var seen = {};

  // Check for a master playlist first
  if (data.playlist && typeof data.playlist === "string") {
    streams.push({
      url: data.playlist,
      quality: "Auto",
      provider: "Kinora (Best)"
    });
  }

  // Then add individual sources
  if (data.sources && Array.isArray(data.sources)) {
    for (var i = 0; i < data.sources.length; i++) {
      var s = data.sources[i];
      if (s.url && !seen[s.url]) {
        seen[s.url] = true;
        streams.push({
          url: s.url,
          quality: s.quality || "auto",
          provider: "Kinora"
        });
      }
    }
  }

  return streams;
}

function getStreams(tmdbId, mediaType, season, episode) {
  var s = Number(season) || 1;
  var e = Number(episode) || 1;

  console.log("[Kinora] getStreams", tmdbId, mediaType, s, e);

  return getMetadata(tmdbId, mediaType)
    .then(function (meta) {
      console.log("[Kinora] Metadata:", meta);
      return getSeed(tmdbId).then(function (seed) {
        console.log("[Kinora] Got seed:", seed);
        return getSourcesFromServer("miami", meta, tmdbId, mediaType, s, e, seed);
      });
    })
    .then(function (data) {
      var found = extractStreams(data);
      console.log("[Kinora] Found", found.length, "streams");

      if (found.length === 0) {
        return [];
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
      console.error("[Kinora] Error:", err.message);
      return [];
    });
}

module.exports = { getStreams };
