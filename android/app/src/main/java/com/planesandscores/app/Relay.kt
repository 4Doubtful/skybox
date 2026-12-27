package com.planesandscores.app

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.net.URI
import java.net.URLEncoder
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.util.Locale

/** An error with an HTTP status and a plain sentence for the user. */
class RelayError(val status: Int, message: String) : Exception(message)

data class RelayReply(val status: Int, val body: JSONObject)

data class PlaneQuery(val lat: Double, val lon: Double, val nm: Int)

data class GeoPoint(val lat: Double, val lon: Double, val label: String)

/**
 * The rules of the native relay: what is allowed, what is trimmed, and which upstream URLs may be called.
 * Kept free of Android classes so it can be unit tested on the JVM.
 */
object RelayRules {
    /** The only upstream hosts this app may talk to. */
    val ALLOWED_HOSTS = setOf(
        "opendata.adsb.fi",
        "api.adsb.lol",
        "site.api.espn.com",
        "geocoding.geo.census.gov",
        "nominatim.openstreetmap.org",
        "feeds.npr.org",
        "feeds.bbci.co.uk",
        "www.espn.com",
        "avweb.com",
        "news.google.com",
    )

    /** Hosts the board page itself may call directly, as the shared contract allows. */
    val ALLOWED_PAGE_HOSTS = setOf("api.adsbdb.com", "api.open-meteo.com", "a.espncdn.com") // the last one is team logos

    const val ESPN = "https://site.api.espn.com/apis/site/v2/sports/"
    const val MAX_QUERY = 200

    val ALL_SPORTS = listOf("cfb", "nfl", "mlb", "golf", "nba", "cbb", "nhl", "mls", "epl", "ucl", "nascar", "f1")
    val DEFAULT_SPORTS = listOf("cfb", "nfl", "mlb", "golf", "nba", "cbb", "nhl")
    val FIELD_SPORTS = setOf("golf", "nascar", "f1")
    val TEAM_SPORTS = ALL_SPORTS.filter { it !in FIELD_SPORTS }
    val NEWS = linkedMapOf(
        "top" to "https://feeds.npr.org/1001/rss.xml",
        "world" to "https://feeds.bbci.co.uk/news/world/rss.xml",
        "sports" to "https://www.espn.com/espn/rss/news",
        "aviation" to "https://avweb.com/feed/",
        "local" to "https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=",
    )
    val SPORT_PATHS = mapOf(
        "nba" to "basketball/nba",
        "cbb" to "basketball/mens-college-basketball",
        "nhl" to "hockey/nhl",
        "mls" to "soccer/usa.1",
        "epl" to "soccer/eng.1",
        "ucl" to "soccer/uefa.champions",
        "golf" to "golf/pga",
        "nascar" to "racing/nascar-premier",
        "f1" to "racing/f1",
        "cfb" to "football/college-football",
        "nfl" to "football/nfl",
        "mlb" to "baseball/mlb",
    )

    /** Aircraft fields the board is allowed to see. */
    val PLANE_FIELDS = listOf(
        "hex", "flight", "r", "t", "alt_baro", "gs", "track", "lat", "lon", "seen_pos", "category", "dbFlags",
    )

    private val DATE_PATTERN = Regex("\\d{8}")
    private val DATE_FORMAT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("uuuuMMdd", Locale.US).withResolverStyle(ResolverStyle.STRICT)

    // ---------- validation ----------

    fun planesQuery(latRaw: String?, lonRaw: String?, nmRaw: String?): PlaneQuery {
        val lat = coordinate("lat", latRaw, 90.0)
        val lon = coordinate("lon", lonRaw, 180.0)
        return PlaneQuery(lat, lon, radius(nmRaw))
    }

    private fun coordinate(name: String, raw: String?, limit: Double): Double {
        val s = raw?.trim().orEmpty()
        if (s.isEmpty()) throw RelayError(400, "Please give $name.")
        val v = s.toDoubleOrNull() ?: throw RelayError(400, "$name must be a number.")
        if (v.isNaN() || v.isInfinite() || v < -limit || v > limit) {
            throw RelayError(400, "$name must be between -${limit.toInt()} and ${limit.toInt()}.")
        }
        return v
    }

    fun radius(raw: String?): Int {
        val s = raw?.trim().orEmpty()
        if (s.isEmpty()) return 10
        val v = s.toDoubleOrNull() ?: throw RelayError(400, "nm must be a whole number from 5 to 90.")
        if (v.isNaN() || v.isInfinite()) throw RelayError(400, "nm must be a whole number from 5 to 90.")
        return Math.round(v).toInt().coerceIn(5, 90)
    }

    fun date(raw: String?): String {
        val s = raw?.trim().orEmpty()
        if (!DATE_PATTERN.matches(s)) throw RelayError(400, "date must look like 20261225.")
        try {
            LocalDate.parse(s, DATE_FORMAT)
        } catch (e: DateTimeParseException) {
            throw RelayError(400, "date must be a real date like 20261225.")
        }
        return s
    }

    fun sport(raw: String?, allowGolf: Boolean): String {
        val s = raw?.trim()?.lowercase(Locale.US).orEmpty()
        if (s.isEmpty()) throw RelayError(400, "Please name a sport.")
        val ok = if (allowGolf) ALL_SPORTS else TEAM_SPORTS
        if (s !in ok) {
            throw RelayError(400, "sport must be one of ${ok.joinToString()}.")
        }
        return s
    }

    fun addressQuery(raw: String?): String {
        val cleaned = raw.orEmpty().replace(Regex("[\\p{Cntrl}]"), " ").replace(Regex("\\s+"), " ").trim()
        if (cleaned.isEmpty()) throw RelayError(400, "Please enter an address.")
        if (cleaned.length > MAX_QUERY) {
            throw RelayError(400, "That address is too long. Enter just the street, town and ZIP code.")
        }
        return cleaned
    }

    // ---------- URL allowlist and builders ----------

    /** Returns the URL only if it is HTTPS and on the fixed list of upstream hosts; throws otherwise. */
    fun allow(raw: String): String {
        val uri = try {
            URI(raw)
        } catch (e: Exception) {
            throw blockedAddress()
        }
        val scheme = uri.scheme?.lowercase(Locale.US)
        val host = uri.host?.lowercase(Locale.US)
        if (scheme != "https" || host == null || host !in ALLOWED_HOSTS) throw blockedAddress()
        if (uri.port != -1 && uri.port != 443) throw blockedAddress()
        if (uri.userInfo != null || uri.fragment != null) throw blockedAddress()
        val path = uri.rawPath ?: ""
        val query = uri.rawQuery
        return buildString {
            append("https://")
            append(host)
            append(path)
            if (query != null) {
                append('?')
                append(query)
            }
        }
    }

    private fun blockedAddress() = RelayError(500, "That data service address is not allowed.")

    fun number(d: Double): String {
        if (d.isNaN() || d.isInfinite()) throw RelayError(400, "That number is not valid.")
        val s = BigDecimal.valueOf(d).stripTrailingZeros().toPlainString()
        return if (s == "-0") "0" else s
    }

    /** Best first: adsb.fi allows a request a second for personal use, adsb.lol 500 a day. */
    fun planesUrls(q: PlaneQuery): List<String> = listOf(
        "https://opendata.adsb.fi/api/v3/lat/${number(q.lat)}/lon/${number(q.lon)}/dist/${q.nm}",
        "https://api.adsb.lol/v2/point/${number(q.lat)}/${number(q.lon)}/${q.nm}",
    )

    fun scoresUrl(sport: String, date: String): String = when (sport) {
        in FIELD_SPORTS -> ESPN + SPORT_PATHS.getValue(sport) + "/scoreboard"
        "cbb" -> ESPN + SPORT_PATHS.getValue("cbb") + "/scoreboard?dates=$date&groups=50&limit=300"
        "cfb" -> ESPN + SPORT_PATHS.getValue("cfb") + "/scoreboard?dates=$date&groups=80&limit=200"
        else -> ESPN + SPORT_PATHS.getValue(sport) + "/scoreboard?dates=$date"
    }

    fun teamsUrl(sport: String): String = ESPN + SPORT_PATHS.getValue(sport) + "/teams?limit=1000"

    fun censusUrl(q: String): String =
        "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress" +
            "?benchmark=Public_AR_Current&format=json&address=" + encode(q)

    fun nominatimUrl(q: String): String =
        "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encode(q)

    private fun encode(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    // ---------- trimming ----------

    fun round(value: Double, places: Int): Double {
        var factor = 1.0
        repeat(places) { factor *= 10.0 }
        return Math.round(value * factor) / factor
    }

    fun round3(value: Double): Double = round(value, 3)

    private fun numeric(obj: JSONObject, key: String): Double? {
        if (!obj.has(key) || obj.isNull(key)) return null
        val v = obj.get(key)
        return if (v is Number) v.toDouble() else null
    }

    private fun copy(src: JSONObject, dst: JSONObject, key: String) {
        if (src.has(key) && !src.isNull(key)) dst.put(key, src.get(key))
    }

    private fun text(obj: JSONObject, key: String): String =
        if (!obj.has(key) || obj.isNull(key)) "" else obj.optString(key, "").trim()

    fun trimPlanes(root: JSONObject): JSONObject {
        val out = JSONArray()
        val ac = root.optJSONArray("ac")
        if (ac != null) {
            for (i in 0 until ac.length()) {
                val a = ac.optJSONObject(i) ?: continue
                val hex = text(a, "hex")
                if (hex.isEmpty()) continue
                val lat = numeric(a, "lat") ?: continue
                val lon = numeric(a, "lon") ?: continue
                val o = JSONObject()
                for (key in PLANE_FIELDS) {
                    if (!a.has(key) || a.isNull(key)) continue
                    when (key) {
                        "lat" -> o.put("lat", round(lat, 4))
                        "lon" -> o.put("lon", round(lon, 4))
                        else -> o.put(key, a.get(key))
                    }
                }
                out.put(o)
            }
        }
        return JSONObject().put("ac", out)
    }

    fun trimScores(root: JSONObject): JSONObject {
        val out = JSONArray()
        val events = root.optJSONArray("events")
        if (events != null) {
            for (i in 0 until events.length()) {
                val ev = events.optJSONObject(i) ?: continue
                out.put(trimEvent(ev))
            }
        }
        return JSONObject().put("events", out)
    }

    private fun trimEvent(ev: JSONObject): JSONObject {
        val e = JSONObject()
        copy(ev, e, "id")
        copy(ev, e, "date")
        copy(ev, e, "name")
        ev.optJSONObject("season")?.let { s ->
            val o = JSONObject()
            copy(s, o, "type")
            copy(s, o, "slug")
            if (o.length() > 0) e.put("season", o)
        }
        ev.optJSONObject("status")?.let { e.put("status", trimStatus(it)) }
        val comps = ev.optJSONArray("competitions")
        val race = (0 until (comps?.length() ?: 0)).mapNotNull { comps?.optJSONObject(it) }
            .firstOrNull { it.optJSONObject("type")?.optString("abbreviation") == "Race" }
        (race ?: comps?.optJSONObject(0))?.let { c ->
            e.put("competitions", JSONArray().put(trimCompetition(c)))
        }
        return e
    }

    private fun trimStatus(st: JSONObject): JSONObject {
        val o = JSONObject()
        copy(st, o, "period")
        st.optJSONObject("type")?.let { t ->
            val to = JSONObject()
            copy(t, to, "state")
            copy(t, to, "name")
            copy(t, to, "shortDetail")
            if (to.length() > 0) o.put("type", to)
        }
        return o
    }

    private fun trimCompetition(c: JSONObject): JSONObject {
        val o = JSONObject()
        c.optJSONObject("status")?.let { s ->
            val so = JSONObject()
            copy(s, so, "period")
            s.optJSONObject("type")?.let { t -> so.put("type", JSONObject().also { copy(t, it, "state") }) }
            if (so.length() > 0) o.put("status", so)
        }
        c.optJSONArray("notes")?.let { notes ->
            val arr = JSONArray()
            for (i in 0 until notes.length()) {
                val n = notes.optJSONObject(i) ?: continue
                val no = JSONObject()
                copy(n, no, "headline")
                if (no.length() > 0) arr.put(no)
            }
            if (arr.length() > 0) o.put("notes", arr)
        }
        c.optJSONArray("broadcasts")?.let { broadcasts ->
            val arr = JSONArray()
            for (i in 0 until broadcasts.length()) {
                val b = broadcasts.optJSONObject(i) ?: continue
                val bo = JSONObject()
                b.optJSONArray("names")?.let { names ->
                    val na = JSONArray()
                    for (j in 0 until names.length()) {
                        val v = names.opt(j)
                        if (v is String) na.put(v)
                    }
                    if (na.length() > 0) bo.put("names", na)
                }
                if (bo.length() > 0) arr.put(bo)
            }
            if (arr.length() > 0) o.put("broadcasts", arr)
        }
        c.optJSONArray("competitors")?.let { comps ->
            val arr = JSONArray()
            for (i in 0 until comps.length()) {
                val t = comps.optJSONObject(i) ?: continue
                arr.put(trimCompetitor(t))
            }
            if (arr.length() > 0) o.put("competitors", arr)
        }
        return o
    }

    private fun trimCompetitor(t: JSONObject): JSONObject {
        val o = JSONObject()
        copy(t, o, "homeAway")
        copy(t, o, "score")
        copy(t, o, "order")
        t.optJSONObject("curatedRank")?.let { r ->
            val ro = JSONObject()
            copy(r, ro, "current")
            if (ro.length() > 0) o.put("curatedRank", ro)
        }
        t.optJSONObject("athlete")?.let { a ->
            val ao = JSONObject()
            copy(a, ao, "displayName")
            if (ao.length() > 0) o.put("athlete", ao)
        }
        t.optJSONObject("team")?.let { team ->
            val to = JSONObject()
            copy(team, to, "displayName")
            copy(team, to, "location")
            copy(team, to, "shortDisplayName")
            copy(team, to, "logo")
            if (to.length() > 0) o.put("team", to)
        }
        return o
    }

    fun newsUrl(feed: String?, placeRaw: String?): String {
        val base = NEWS[feed] ?: throw RelayError(400, "feed must be one of ${NEWS.keys.joinToString()}.")
        if (feed != "local") return base
        val place = placeRaw.orEmpty().replace(Regex("[\\p{Cntrl}\\s]+"), " ").trim()
        if (place.length !in 2..60) throw RelayError(400, "place must be a town name.")
        return base + encode("$place when:1d")
    }

    private val ENTITIES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ",
        "lsquo" to "\u2018", "rsquo" to "\u2019", "ldquo" to "\u201c", "rdquo" to "\u201d", "ndash" to "\u2013", "mdash" to "\u2014", "hellip" to "\u2026", "eacute" to "\u00e9")

    private fun decode(s: String): String = Regex("&(#[xX][0-9a-fA-F]{1,6}|#\\d{1,7}|[a-zA-Z]+);").replace(s) { m ->
        val code = m.groupValues[1]
        if (code[0] != '#') return@replace ENTITIES[code] ?: m.value
        val n = if (code[1] == 'x' || code[1] == 'X') code.drop(2).toInt(16) else code.drop(1).toInt()
        if (n in 1..0x10ffff) String(Character.toChars(n)) else ""
    }

    /** Headlines and times, nothing else. The page still shows titles as plain text. */
    fun trimNews(xml: String): JSONObject {
        if ("<item" !in xml) throw RelayError(502, "News is not available right now.")
        val out = JSONArray()
        for (m in Regex("<item\\b.*?</item>", RegexOption.DOT_MATCHES_ALL).findAll(xml).take(40)) {
            val title = Regex("<title>(.*?)</title>", RegexOption.DOT_MATCHES_ALL).find(m.value)?.groupValues?.get(1) ?: continue
            val date = Regex("<pubDate>(.*?)</pubDate>", RegexOption.DOT_MATCHES_ALL).find(m.value)?.groupValues?.get(1)?.trim() ?: continue
            val at = try {
                java.time.ZonedDateTime.parse(date, DateTimeFormatter.RFC_1123_DATE_TIME).toEpochSecond()
            } catch (e: DateTimeParseException) {
                continue
            }
            val plain = decode(title.replace("<![CDATA[", "").replace("]]>", "")).replace(Regex("<[^>]*>"), "").replace(Regex("\\s+"), " ").trim()
            out.put(JSONObject().put("title", plain).put("at", at))
        }
        return JSONObject().put("items", out)
    }

    fun trimTeams(root: JSONObject): JSONObject {
        val out = JSONArray()
        val names = sortedSetOf<String>()
        val teams = root.optJSONArray("sports")
            ?.optJSONObject(0)
            ?.optJSONArray("leagues")
            ?.optJSONObject(0)
            ?.optJSONArray("teams")
        if (teams != null) {
            for (i in 0 until teams.length()) {
                val team = teams.optJSONObject(i)?.optJSONObject("team") ?: continue
                val name = text(team, "displayName")
                if (name.isNotEmpty()) names.add(name)
            }
        }
        for (name in names) out.put(name)
        return JSONObject().put("teams", out)
    }

    fun parseCensus(root: JSONObject): GeoPoint? {
        val match = root.optJSONObject("result")
            ?.optJSONArray("addressMatches")
            ?.optJSONObject(0) ?: return null
        val coordinates = match.optJSONObject("coordinates") ?: return null
        val lat = numeric(coordinates, "y") ?: return null
        val lon = numeric(coordinates, "x") ?: return null
        return GeoPoint(lat, lon, text(match, "matchedAddress"))
    }

    fun parseNominatim(root: JSONArray): GeoPoint? {
        val first = root.optJSONObject(0) ?: return null
        val lat = text(first, "lat").toDoubleOrNull() ?: return null
        val lon = text(first, "lon").toDoubleOrNull() ?: return null
        return GeoPoint(lat, lon, text(first, "display_name"))
    }

    fun geocodeResult(point: GeoPoint): JSONObject =
        JSONObject()
            .put("lat", round3(point.lat))
            .put("lon", round3(point.lon))
            .put("label", point.label)
}

/**
 * The relay itself. [fetchText] downloads an already-allowed HTTPS URL and returns the body.
 * Tests pass a stub fetcher with saved samples; the app passes [RelayClient::getText].
 */
class Relay(private val fetchText: (String) -> String) {

    fun handle(method: String, path: String, query: Map<String, String>): RelayReply {
        return try {
            if (path == "/v1/geocode") {
                // WebView's request interception does not expose POST bodies, so geocoding runs
                // natively from the settings screen instead of through the page.
                throw RelayError(400, "Geocoding is done in the app's settings screen.")
            }
            if (method != "GET") throw RelayError(405, "That method is not supported.")
            when (path) {
                "/v1/planes" -> RelayReply(200, planes(query))
                "/v1/scores" -> RelayReply(200, scores(query))
                "/v1/teams" -> RelayReply(200, teams(query))
                "/v1/news" -> RelayReply(200, news(query))
                else -> throw RelayError(404, "Not found.")
            }
        } catch (e: RelayError) {
            RelayReply(e.status, JSONObject().put("error", e.message ?: "Something went wrong."))
        } catch (e: Exception) {
            RelayReply(502, JSONObject().put("error", UPSTREAM_ERROR))
        }
    }

    private fun planes(query: Map<String, String>): JSONObject {
        val q = RelayRules.planesQuery(query["lat"], query["lon"], query["nm"])
        val (first, backup) = RelayRules.planesUrls(q).map(RelayRules::allow)
        val root = try {
            JSONObject(fetchText(first))
        } catch (e: Exception) {
            JSONObject(fetchText(backup))
        }
        return RelayRules.trimPlanes(root)
    }

    private fun scores(query: Map<String, String>): JSONObject {
        val sport = RelayRules.sport(query["sport"], allowGolf = true)
        val date = if (sport in RelayRules.FIELD_SPORTS) {
            // Golf and racing ignore the date; do not reject a missing or odd one.
            query["date"]?.trim().orEmpty()
        } else {
            RelayRules.date(query["date"])
        }
        val url = RelayRules.allow(RelayRules.scoresUrl(sport, date))
        return RelayRules.trimScores(JSONObject(fetchText(url)))
    }

    private fun news(query: Map<String, String>): JSONObject =
        RelayRules.trimNews(fetchText(RelayRules.allow(RelayRules.newsUrl(query["feed"], query["place"]))))

    private fun teams(query: Map<String, String>): JSONObject {
        val sport = RelayRules.sport(query["sport"], allowGolf = false)
        val url = RelayRules.allow(RelayRules.teamsUrl(sport))
        return RelayRules.trimTeams(JSONObject(fetchText(url)))
    }

    /** Turns an address into rounded coordinates. Never stores or logs the address. */
    fun geocode(rawQuery: String?): JSONObject {
        val q = RelayRules.addressQuery(rawQuery)
        var reached = false
        try {
            val body = fetchText(RelayRules.allow(RelayRules.censusUrl(q)))
            reached = true
            RelayRules.parseCensus(JSONObject(body))?.let { return RelayRules.geocodeResult(it) }
        } catch (e: Exception) {
            // Fall through to OpenStreetMap.
        }
        try {
            val body = fetchText(RelayRules.allow(RelayRules.nominatimUrl(q)))
            reached = true
            RelayRules.parseNominatim(JSONArray(body))?.let { return RelayRules.geocodeResult(it) }
        } catch (e: Exception) {
            // Reported below.
        }
        if (!reached) throw RelayError(502, "Could not reach the address lookup. Check the internet connection and try again.")
        throw RelayError(404, "Could not find that address. Try just the street, town and ZIP code.")
    }

    companion object {
        const val UPSTREAM_ERROR = "The data service did not answer. Check the internet connection and try again."
    }
}
