package com.planesandscores.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.URI

class RelayTest {
    // The same saved feeds the website relay is tested with.
    private fun saved(name: String) = File("../../relay/test/fixtures/$name.json").readText()

    @Test fun onlyFixedHttpsHosts() {
        for (bad in listOf("http://api.adsb.lol/v2", "https://example.com/", "https://api.adsb.lol@example.com/", "https://api.adsb.lol:8443/", "file:///etc/hosts")) {
            assertThrows(bad, RelayError::class.java) { RelayRules.allow(bad) }
        }
        assertEquals("https://api.adsb.lol/v2/point/1/2/3", RelayRules.allow("https://api.adsb.lol/v2/point/1/2/3"))
    }

    @Test fun planesKeepPositionAndDropTheRest() {
        var asked = ""
        val reply = Relay { asked = it; saved("adsb_jfk") }.handle("GET", "/v1/planes", mapOf("lat" to "40.64", "lon" to "-73.78", "nm" to "12"))
        assertEquals("https://opendata.adsb.fi/api/v3/lat/40.64/lon/-73.78/dist/12", asked)
        val ac = reply.body.getJSONArray("ac")
        val raw = JSONObject(saved("adsb_jfk")).getJSONArray("ac")
        assertTrue(ac.length() > 0)
        assertEquals(raw.getJSONObject(0).getDouble("lat"), ac.getJSONObject(0).getDouble("lat"), 0.0001)
        for (key in ac.getJSONObject(0).keys()) assertTrue(key, key in RelayRules.PLANE_FIELDS)
    }

    @Test fun planesFallBackToTheSecondFeed() {
        val asked = mutableListOf<String>()
        val reply = Relay { asked += it; if ("adsb.fi" in it) throw java.io.IOException("down") else saved("adsb_jfk") }
            .handle("GET", "/v1/planes", mapOf("lat" to "40.64", "lon" to "-73.78", "nm" to "12"))
        assertEquals(200, reply.status)
        assertEquals("https://api.adsb.lol/v2/point/40.64/-73.78/12", asked.last())
        assertEquals(2, asked.size)
    }

    @Test fun scoresAndTeams() {
        val relay = Relay { saved(if ("/teams" in it) "espn_teams_nfl" else "espn_nfl") }
        val game = relay.handle("GET", "/v1/scores", mapOf("sport" to "nfl", "date" to "20261227")).body.getJSONArray("events").getJSONObject(0)
        assertTrue(game.getJSONObject("status").getJSONObject("type").has("state"))
        assertEquals(2, game.getJSONArray("competitions").getJSONObject(0).getJSONArray("competitors").length())
        assertEquals(8, relay.handle("GET", "/v1/teams", mapOf("sport" to "nfl")).body.getJSONArray("teams").length()) // the saved sample holds 8
    }

    @Test fun racingKeepsTheRaceAndNewsKeepsHeadlines() {
        val f1 = Relay { saved("espn_f1") }.handle("GET", "/v1/scores", mapOf("sport" to "f1")).body.getJSONArray("events").getJSONObject(0)
        val race = f1.getJSONArray("competitions").getJSONObject(0)
        assertEquals("post", race.getJSONObject("status").getJSONObject("type").getString("state"))
        assertEquals("Max Verstappen", race.getJSONArray("competitors").getJSONObject(0).getJSONObject("athlete").getString("displayName"))
        var asked = ""
        val xml = File("../../relay/test/fixtures/news.xml").readText()
        val items = Relay { asked = it; xml }.handle("GET", "/v1/news", mapOf("feed" to "local", "place" to "Queens, NY")).body.getJSONArray("items")
        assertEquals("https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=Queens%2C%20NY%20when%3A1d", asked)
        assertEquals("Storm & snow close roads in the north", items.getJSONObject(0).getString("title"))
        assertEquals(5, items.length())
        assertEquals(400, Relay { throw AssertionError(it) }.handle("GET", "/v1/news", mapOf("feed" to "local")).status)
    }

    @Test fun badInputNeverReachesTheNetwork() {
        val relay = Relay { throw AssertionError("asked for $it") }
        assertEquals(400, relay.handle("GET", "/v1/planes", mapOf("lat" to "x", "lon" to "1")).status)
        assertEquals(400, relay.handle("GET", "/v1/scores", mapOf("sport" to "nfl", "date" to "20261399")).status)
        assertEquals(404, relay.handle("GET", "/v1/other", emptyMap()).status)
    }

    @Test fun addressFallsBackAndIsRounded() {
        val g = Relay { if ("census" in it) saved("census_empty") else saved("nominatim") }.geocode("1 Example Road")
        assertEquals(RelayRules.round3(g.getDouble("lat")), g.getDouble("lat"), 0.0)
        assertThrows(RelayError::class.java) { Relay { if ("census" in it) saved("census_empty") else JSONArray().toString() }.geocode("nowhere") }
    }

    @Test fun designCodesAreFoundInPastedLinks() {
        assertEquals("sky1.eyJiZyI6IiMxMTEx", SettingsStore.findDesign("look: https://example.com/design.html#sky1.eyJiZyI6IiMxMTEx thanks"))
        assertEquals(null, SettingsStore.findDesign("hello"))
        val s = BoardHost.settingsJson(40.64, -73.78, "America/New_York", 8, emptyList(), emptyList(), 23, 7, "sky1.abc")
        assertEquals("sky1.abc", s!!.getString("design"))
    }

    @Test fun boardFindsItsSettings() {
        // index.html loads host.js relative to itself, so the app must answer at exactly that address.
        assertEquals(URI(BoardHost.PAGE).resolve("host.js").path, BoardHost.HOST_SCRIPT)
        assertTrue(File("../../web/index.html").readText().contains("<script src=\"host.js\"></script>"))
        val s = BoardHost.settingsJson(40.64123, -73.78, "America/New_York", 8, listOf("nfl", "chess"), listOf("New York Giants"), 23, 7)
        val js = BoardHost.hostJs(s)
        assertTrue(js.contains("40.641") && !js.contains("40.64123") && !js.contains("chess"))
        assertFalse(BoardHost.pageUrl("x&y").contains("demo"))
    }
}
