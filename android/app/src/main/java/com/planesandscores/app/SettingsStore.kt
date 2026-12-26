package com.planesandscores.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.ZoneId

/**
 * Settings stay on the device in private SharedPreferences.
 * Coordinates are stored as whole thousandths, so nothing finer than 3 decimals is ever kept,
 * and the address itself is never stored.
 */
class SettingsStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("board", Context.MODE_PRIVATE)

    fun hasLocation(): Boolean = prefs.contains(KEY_LAT) && prefs.contains(KEY_LON)

    fun lat(): Double? = if (prefs.contains(KEY_LAT)) prefs.getInt(KEY_LAT, 0) / 1000.0 else null

    fun lon(): Double? = if (prefs.contains(KEY_LON)) prefs.getInt(KEY_LON, 0) / 1000.0 else null

    fun setLocation(lat: Double, lon: Double) {
        val latMilli = Math.round(lat * 1000.0).toInt()
        val lonMilli = Math.round(lon * 1000.0).toInt()
        prefs.edit().putInt(KEY_LAT, latMilli).putInt(KEY_LON, lonMilli).apply()
    }

    var radiusMi: Int
        get() = prefs.getInt(KEY_RADIUS, 8).coerceIn(2, 40)
        set(value) {
            prefs.edit().putInt(KEY_RADIUS, value.coerceIn(2, 40)).apply()
        }

    fun sports(): List<String> {
        val saved = prefs.getStringSet(KEY_SPORTS, null) ?: return RelayRules.DEFAULT_SPORTS
        return RelayRules.ALL_SPORTS.filter { it in saved }
    }

    fun setSports(list: Collection<String>) {
        prefs.edit().putStringSet(KEY_SPORTS, list.filter { it in RelayRules.ALL_SPORTS }.toSet()).apply()
    }

    fun teams(): List<String> {
        val raw = prefs.getString(KEY_TEAMS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val out = ArrayList<String>()
            for (i in 0 until arr.length()) {
                if (arr.isNull(i)) continue
                val name = arr.optString(i, "").trim()
                if (name.isNotEmpty()) out.add(name)
            }
            out.take(8)
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun setTeams(list: List<String>) {
        val arr = JSONArray()
        list.map { it.trim().take(60) }.filter { it.isNotEmpty() }.distinct().take(8).forEach { arr.put(it) }
        prefs.edit().putString(KEY_TEAMS, arr.toString()).apply()
    }

    var nightStart: Int
        get() = prefs.getInt(KEY_NIGHT_START, 23).coerceIn(0, 23)
        set(value) {
            prefs.edit().putInt(KEY_NIGHT_START, value.coerceIn(0, 23)).apply()
        }

    var nightEnd: Int
        get() = prefs.getInt(KEY_NIGHT_END, 7).coerceIn(0, 23)
        set(value) {
            prefs.edit().putInt(KEY_NIGHT_END, value.coerceIn(0, 23)).apply()
        }

    fun news(): List<String> = (prefs.getStringSet(KEY_NEWS, null) ?: emptySet()).let { saved -> RelayRules.NEWS.keys.filter { it in saved } }

    fun setNews(list: Collection<String>) {
        prefs.edit().putStringSet(KEY_NEWS, list.filter { it in RelayRules.NEWS }.toSet()).apply()
    }

    var newsPlace: String
        get() = prefs.getString(KEY_NEWS_PLACE, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_NEWS_PLACE, value.trim().take(60)).apply()
        }

    /** A code from the Skybox design page. The page checks it again before using it. */
    var design: String
        get() = prefs.getString(KEY_DESIGN, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_DESIGN, findDesign(value) ?: "").apply()
        }

    fun boardSettingsJson(): JSONObject? = BoardHost.settingsJson(
        lat = lat(),
        lon = lon(),
        tz = ZoneId.systemDefault().id,
        radiusMi = radiusMi,
        sports = sports(),
        teams = teams(),
        nightStart = nightStart,
        nightEnd = nightEnd,
        design = design,
    )?.put("news", JSONArray(news()))?.put("news_place", newsPlace)

    companion object {
        /** The design code inside pasted text or a link; null when there is none. */
        fun findDesign(text: String): String? = Regex("sky1\\.[A-Za-z0-9_-]{10,4000}").find(text)?.value

        private const val KEY_NEWS = "news"
        private const val KEY_NEWS_PLACE = "news_place"
        private const val KEY_DESIGN = "design"
        private const val KEY_LAT = "lat_milli"
        private const val KEY_LON = "lon_milli"
        private const val KEY_RADIUS = "radius_mi"
        private const val KEY_SPORTS = "sports"
        private const val KEY_TEAMS = "teams"
        private const val KEY_NIGHT_START = "night_start"
        private const val KEY_NIGHT_END = "night_end"
    }
}
