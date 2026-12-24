package com.planesandscores.app

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** HTTPS GET with the app's fixed allowlist, no redirects, a plain user agent and a size cap. */
object RelayClient {
    private const val CONNECT_TIMEOUT_MS = 12_000
    private const val READ_TIMEOUT_MS = 12_000
    private const val MAX_BYTES = 4 * 1024 * 1024
    const val USER_AGENT = "planes-and-scores-android/1.0 (+https://github.com/4Doubtful/planes-and-scores)"

    fun getText(rawUrl: String): String {
        val allowed = RelayRules.allow(rawUrl)
        val conn = (URL(allowed).openConnection() as HttpsURLConnection)
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = CONNECT_TIMEOUT_MS
            conn.readTimeout = READ_TIMEOUT_MS
            conn.requestMethod = "GET"
            conn.useCaches = false
            conn.setRequestProperty("User-Agent", USER_AGENT)
            conn.setRequestProperty("Accept", "application/json")
            val code = conn.responseCode
            if (code !in 200..299) {
                throw RelayError(502, "The data service answered with an error ($code). Try again shortly.")
            }
            val bytes = conn.inputStream.use { readLimited(it) }
            return String(bytes, Charsets.UTF_8)
        } catch (e: RelayError) {
            throw e
        } catch (e: Exception) {
            throw RelayError(502, Relay.UPSTREAM_ERROR)
        } finally {
            conn.disconnect()
        }
    }

    private fun readLimited(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(16 * 1024)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            if (out.size() + n > MAX_BYTES) throw RelayError(502, "The data service sent too much data.")
            out.write(buffer, 0, n)
        }
        return out.toByteArray()
    }
}
