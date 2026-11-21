package example.superapp.citizen

import android.content.Context

// Stores the session token and language on the device. Tokens are removed on sign-out.
object Session {
    private const val FILE = "session"
    private var prefs: android.content.SharedPreferences? = null

    fun init(context: Context) {
        prefs = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
    }

    fun token(): String? = prefs?.getString("token", null)
    fun saveToken(token: String) { prefs?.edit()?.putString("token", token)?.apply() }
    fun clearToken() { prefs?.edit()?.remove("token")?.apply() }

    fun locale(): String = prefs?.getString("locale", "en") ?: "en"
    fun saveLocale(tag: String) { prefs?.edit()?.putString("locale", tag)?.apply() }

    // Used before Application.onCreate runs, when the activity needs the language.
    fun localeFrom(context: Context): String =
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("locale", "en") ?: "en"
}
