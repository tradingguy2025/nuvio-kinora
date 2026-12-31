// kinora.js - Final Nuvio provider using api.wecollege.net

var API_BASE = "https://api.wecollege.net";
var DB_BASE = "https://db.wecollege.net";

var STREAM_HEADERS = {
  "Referer": "https://www.vidy.st/"
};

var API_HEADERS = {
  "Origin": "https://www.vidy.st",
  "Referer": "https://www.vidy.st/",
  "User-Agent": "Mozilla/5.0"
};

function cipherInit(seed, tmdbId) {
  var state = new Uint32Array(4);
  var s = String(seed) + ":" + String(tmdbId);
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

function decryptPayload(encryptedBase64, seed, tmdbId) {
  var b64 = encryptedBase64.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";

  var binary = atob(b64);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  var state = cipherInit(seed, tmdbId);
  var out = new Uint8Array(bytes.length);
  for (var j = 0; j < bytes.length; j++) {
    var keyByte = cipherStep(state) & 0xFF;
    out[j] = bytes[j] ^ keyByte;
  }

  var text = "";
  for (var k = 0; k < out.length; k++) {
    text += String.fromCharCode(out[k]);
  }

  if (text.indexOf("mvm1") === 0) {
    text = text.slice(4);
  }
  return text;
}

function fetchJSON(url) {
  return fetch(url, { headers: API_HEADERS }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  });
}

function fetchText(url) {
  return fetch(url, { headers: API_HEADERS }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  });
}

function getMetadata(tmdbId, mediaType) {
  var type = mediaType === "tv" ? "tv" : "movie";
  var url = DB_BASE + "/3/" + type + "/" + tmdbId +
    "?append_to_response=external_ids&language=en";

  return fetchJSON(url).then(function (data) {
    return {
      title: data.title || data.name || "",
      year: (data.release_date || data.first_air_date || "").slice(0, 4),
      imdbId: (data.external_ids && data.external_ids.imdb_id) || "",
      totalSeasons: data.number_of_seasons || 1
    };
  });
}

function getSeed(tmdbId) {
  var url = API_BASE + "/seed?mediaId=" + tmdbId;
  return fetchJSON(url).then(function (data) {
    return data.seed;
  });
}

function getSources(server, meta, tmdbId, mediaType, season, episode, seed) {
  var type = mediaType === "tv" ? "tv" : "movie";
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

  return fetchText(url).then(function (encryptedText) {
    var decrypted = decryptPayload(encryptedText, seed, tmdbId);
    return JSON.parse(decrypted);
  });
}

function extractStreams(data) {
  var streams = [];
  var seen = {};

  if (data.playlist && typeof data.playlist === "string" && !seen[data.playlist]) {
    seen[data.playlist] = true;
    streams.push({
      url: data.playlist,
      quality: "Auto",
      provider: "Kinora Best"
    });
  }

  if (data.sources && data.sources.length) {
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
  var servers = ["miami", "boise", "phoenix", "reno"];

  return getMetadata(tmdbId, mediaType).then(function (meta) {
    return getSeed(tmdbId).then(function (seed) {
      var promises = [];
      for (var i = 0; i < servers.length; i++) {
        promises.push(
          getSources(servers[i], meta, tmdbId, mediaType, s, e, seed)
            .then(function (data) { return extractStreams(data); })
            .catch(function () { return []; })
        );
      }
      return Promise.all(promises);
    });
  }).then(function (results) {
    var all = [];
    var seen = {};

    for (var i = 0; i < results.length; i++) {
      for (var j = 0; j < results[i].length; j++) {
        var st = results[i][j];
        if (!seen[st.url]) {
          seen[st.url] = true;
          all.push(st);
        }
      }
    }

    return all.map(function (st) {
      return {
        name: "Kinora",
        title: st.provider + " · " + st.quality,
        url: st.url,
        quality: String(st.quality),
        headers: STREAM_HEADERS,
        behaviorHints: {
          notWebReady: true,
          proxyHeaders: { request: STREAM_HEADERS }
        }
      };
    });
  }).catch(function (err) {
    console.log("[Kinora] error: " + err.message);
    return [];
  });
}

module.exports = { getStreams: getStreams };
