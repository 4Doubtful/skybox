package com.planesandscores.app

import org.json.JSONArray
import org.json.JSONObject

/**
 * Addresses and the injected host script for the bundled board page.
 * The board is served from WebViewAssetLoader's HTTPS origin, so it is a normal secure page
 * with no hosted relay and no JavaScript bridge.
 */
object BoardHost {
    const val ASSETS_HOST = "appassets.androidplatform.net"
    const val ORIGIN = "https://$ASSETS_HOST"
    const val RELAY = "$ORIGIN/relay"
    const val PAGE = "$ORIGIN/assets/index.html"

    /** index.html asks for host.js next to itself. */
    const val HOST_SCRIPT = "/assets/host.js"

    /** Settings in the same shape and names as app.py's config; null when no location is saved. */
    fun settingsJson(
        lat: Double?,
        lon: Double?,
        tz: String,
        radiusMi: Int,
        sports: List<String>,
        teams: List<String>,
        nightStart: Int,
        nightEnd: Int,
        design: String = "",
    ): JSONObject? {
        if (lat == null || lon == null) return null
        val cleanTeams = teams.map { it.trim().take(60) }.filter { it.isNotEmpty() }.distinct().take(8)
        return JSONObject()
            .put("lat", RelayRules.round3(lat))
            .put("lon", RelayRules.round3(lon))
            .put("tz", tz)
            .put("radius_mi", radiusMi.coerceIn(2, 40))
            .put("sports", JSONArray(sports.filter { it in RelayRules.ALL_SPORTS }))
            .put("teams", JSONArray(cleanTeams))
            .put("night_start", nightStart.coerceIn(0, 23))
            .put("night_end", nightEnd.coerceIn(0, 23))
            .put("design", design)
    }

    /** Served in place of the host.js the repo does not ship. */
    fun hostJs(settings: JSONObject?): String {
        val host = JSONObject()
            .put("relay", RELAY)
            .put("settings", settings ?: JSONObject.NULL)
            .put("message", "Open the Skybox app to enter your address.")
        return "window.BOARD_HOST = $host;\n"
    }

    fun pageUrl(demo: String? = null): String {
        val d = demo?.trim()?.lowercase() ?: return PAGE
        if (d.isEmpty() || d.length > 20) return PAGE
        if (!d.all { it in 'a'..'z' || it in '0'..'9' || it == '_' || it == '-' }) return PAGE
        return "$PAGE?demo=$d"
    }
}
