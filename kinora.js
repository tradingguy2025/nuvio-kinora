// kinora.js - Nuvio provider for kinora.lol

const KINORA_BASE = "https://kinora.lol";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// The headers that work for moon.goldenkite.top CDN
const STREAM_HEADERS = {
    "User-Agent": "okhttp/4.12.0",
    "Referer": "https://www.movy.sx/",
    "Origin": "https://www.movy.sx"
};

// Candidate API endpoints for fetching streams
const STREAM_ENDPOINTS = [
    (type, id, s, e) => `${KINORA_BASE}/api/stream/${type}/${id}${type === 'tv' ? `?season=${s}&episode=${e}` : ''}`,
    (type, id, s, e) => `${KINORA_BASE}/api/sources/${type}/${id}${type === 'tv' ? `?season=${s}&episode=${e}` : ''}`,
    (type, id, s, e) => `${KINORA_BASE}/api/source/${type}/${id}${type === 'tv' ? `?season=${s}&episode=${e}` : ''}`,
    (type, id, s, e) => `${KINORA_BASE}/api/title/${type}/${id}/streams${type === 'tv' ? `?season=${s}&episode=${e}` : ''}`
];

async function fetchJSON(url) {
    const res = await fetch(url, {
        headers: { "Accept": "application/json", "Referer": KINORA_BASE + "/", "User-Agent": UA }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

function collectStreams(node, found, seen, depth = 0) {
    if (!node || depth > 6) return;

    if (Array.isArray(node)) {
        node.forEach(item => collectStreams(item, found, seen, depth + 1));
        return;
    }

    if (typeof node === "string" && (node.startsWith("http") || node.startsWith("/"))) {
        const url = node.startsWith("/") ? KINORA_BASE + node : node;
        if (!seen[url] && !/youtube|\.jpg|\.png|\.css|\.js|trailer|embed/i.test(url)) {
            seen[url] = true;
            found.push({ url, quality: "auto", provider: "Kinora" });
        }
        return;
    }

    if (typeof node !== "object") return;

    const direct = node.stream_url || node.url || node.file || node.src || node.link;
    if (typeof direct === "string") {
        const url = direct.startsWith("/") ? KINORA_BASE + direct : direct;
        if (!seen[url] && !/youtube|\.jpg|\.png|\.css|\.js|trailer|embed/i.test(url)) {
            seen[url] = true;
            found.push({
                url,
                quality: node.quality || node.label || node.resolution || "auto",
                provider: node.provider || node.server || node.name || "Kinora"
            });
        }
    }

    const keys = ["streams", "sources", "servers", "data", "result", "items", "links"];
    keys.forEach(k => { if (node[k]) collectStreams(node[k], found, seen, depth + 1); });
}

async function getStreams(tmdbId, mediaType, season, episode) {
    const type = mediaType === "tv" ? "tv" : "movie";
    const s = Number(season) || 1;
    const e = Number(episode) || 1;

    for (const endpointBuilder of STREAM_ENDPOINTS) {
        try {
            const url = endpointBuilder(type, tmdbId, s, e);
            const data = await fetchJSON(url);
            const found = [];
            collectStreams(data, found, {});
            if (found.length > 0) {
                // Return in Nuvio format with behaviorHints
                return found.map(stream => ({
                    name: "Kinora",
                    title: `${stream.provider} · ${stream.quality}`,
                    url: stream.url,
                    quality: String(stream.quality),
                    behaviorHints: {
                        notWebReady: true,
                        proxyHeaders: {
                            request: STREAM_HEADERS
                        }
                    }
                }));
            }
        } catch (err) {
            console.log(`[Kinora] Endpoint failed: ${endpointBuilder(type, tmdbId, s, e)} - ${err.message}`);
        }
    }

    return []; // No streams found
}

module.exports = { getStreams };