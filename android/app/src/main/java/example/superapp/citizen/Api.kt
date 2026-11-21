package example.superapp.citizen

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class ApiException(val code: String, message: String) : Exception(message)

// Calls the Super App API. Callers run these on Dispatchers.IO.
object Api {
    private val base: String = BuildConfig.API_BASE_URL
    var token: String? = null

    private fun call(method: String, path: String, body: JSONObject? = null): JSONObject {
        val conn = (URL(base + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 10_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/json")
            token?.let { setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
        }
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
        val json = JSONObject(text)
        if (status !in 200..299) {
            val err = json.optJSONObject("error")
            throw ApiException(err?.optString("code") ?: "HTTP_$status", err?.optString("message") ?: "Request failed")
        }
        return json
    }

    private fun data(method: String, path: String, body: JSONObject? = null): JSONObject =
        call(method, path, body).optJSONObject("data") ?: JSONObject()

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    private fun contactBody(contact: String): JSONObject =
        JSONObject().put(if (contact.contains("@")) "email" else "phone", contact.trim())

    // ---- sign-in and account ----
    fun reference(): JSONObject = data("GET", "/v1/reference")

    // Returns the development code when the server runs in development mode; otherwise null.
    fun requestCode(contact: String): String? {
        val d = data("POST", "/v1/auth/code", contactBody(contact))
        return if (d.has("devCode")) d.getString("devCode") else null
    }

    fun verifyCode(contact: String, code: String): String {
        val d = data("POST", "/v1/auth/session", contactBody(contact).put("code", code.trim()))
        token = d.getString("token")
        return token!!
    }

    fun me(): JSONObject = data("GET", "/v1/me")

    fun setLocale(locale: String) {
        if (token != null) data("PUT", "/v1/me/preferences", JSONObject().put("locale", locale))
    }

    fun signOut() {
        if (token != null) runCatching { call("POST", "/v1/me/sign-out") }
        token = null
    }

    fun setDefaultCity(code: String) { data("PUT", "/v1/me/default-city", JSONObject().put("cityCode", code)) }

    fun consents(): JSONArray = data("GET", "/v1/me/consents").getJSONArray("consents")

    fun setConsent(purpose: String, granted: Boolean) {
        data("PUT", "/v1/me/consents", JSONObject().put("purpose", purpose).put("policyVersion", "2026-11-01")
            .put("decision", if (granted) "granted" else "revoked"))
    }

    fun requestExport() { data("POST", "/v1/me/export") }

    fun deleteAccount() { data("DELETE", "/v1/me") }

    // ---- discover and places ----
    fun discover(city: String, query: String?): JSONObject {
        val q = if (query.isNullOrBlank()) "" else "&q=" + enc(query)
        return data("GET", "/v1/discover?city=${enc(city)}$q&limit=30")
    }

    fun record(id: String): JSONObject = data("GET", "/v1/directory/records/${enc(id)}")

    fun directionsGeo(id: String): String =
        data("GET", "/v1/directory/records/${enc(id)}/directions").getJSONObject("links").getString("geo")

    fun favorites(): JSONArray = data("GET", "/v1/me/favorites").getJSONArray("favorites")

    fun setFavorite(id: String, saved: Boolean) {
        data(if (saved) "PUT" else "DELETE", "/v1/me/favorites/${enc(id)}")
    }

    fun notes(recordId: String): JSONArray = data("GET", "/v1/me/notes?recordId=${enc(recordId)}").getJSONArray("notes")

    fun addNote(recordId: String, text: String) {
        data("POST", "/v1/me/notes", JSONObject().put("recordId", recordId).put("noteText", text))
    }

    fun report(recordId: String, description: String) {
        data("POST", "/v1/directory/records/${enc(recordId)}/reports",
            JSONObject().put("reportType", "incorrect").put("description", description))
    }

    // ---- offline ----
    fun packages(): JSONObject = data("GET", "/v1/offline/packages")

    fun downloadPlaces(name: String, city: String) {
        data("POST", "/v1/offline/packages", JSONObject().put("packageType", "directory_subset")
            .put("packageName", name).put("selection", JSONObject().put("city", city)))
    }

    fun deletePackage(id: String) { data("DELETE", "/v1/offline/packages/${enc(id)}") }

    // ---- mini-apps ----
    fun catalog(city: String): JSONArray = data("GET", "/v1/mini-apps?city=${enc(city)}").getJSONArray("items")

    fun grants(): JSONArray = data("GET", "/v1/me/mini-app-grants").getJSONArray("grants")

    fun setGrant(appId: String, permission: String, grant: Boolean) {
        data("PUT", "/v1/me/mini-app-grants/${enc(appId)}", JSONObject().put("permissionCode", permission)
            .put("action", if (grant) "grant" else "revoke"))
    }

    fun bridge(appId: String, method: String): JSONObject =
        data("POST", "/v1/mini-apps/${enc(appId)}/bridge/${enc(method)}", JSONObject())
}
