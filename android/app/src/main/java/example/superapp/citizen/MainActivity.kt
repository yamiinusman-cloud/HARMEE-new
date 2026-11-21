package example.superapp.citizen

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

class MainActivity : ComponentActivity() {

    // Applies the language chosen by the user before any resources are read.
    override fun attachBaseContext(base: Context) {
        val config = Configuration(base.resources.configuration)
        config.setLocale(Locale.forLanguageTag(Session.localeFrom(base)))
        super.attachBaseContext(base.createConfigurationContext(config))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                AppRoot(onLanguageChanged = { recreate() })
            }
        }
    }
}

sealed class Route {
    object SignIn : Route()
    object Discover : Route()
    object Saved : Route()
    object Apps : Route()
    object Account : Route()
    object Language : Route()
    data class Place(val id: String) : Route()
}

@Composable
fun AppRoot(onLanguageChanged: () -> Unit) {
    var route by remember { mutableStateOf<Route>(if (Api.token == null) Route.SignIn else Route.Discover) }
    val tabs = listOf(
        Triple(Route.Discover, "⌕", R.string.nav_discover),
        Triple(Route.Saved, "★", R.string.nav_saved),
        Triple(Route.Apps, "▦", R.string.nav_apps),
        Triple(Route.Account, "☺", R.string.nav_account),
        Triple(Route.Language, "⚙", R.string.nav_settings),
    )
    Scaffold(
        bottomBar = {
            if (route != Route.SignIn) {
                NavigationBar {
                    tabs.forEach { (tabRoute, icon, label) ->
                        NavigationBarItem(
                            selected = route == tabRoute,
                            onClick = { route = tabRoute },
                            icon = { Text(icon) },
                            label = { Text(stringResource(label)) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            when (val r = route) {
                Route.SignIn -> SignInScreen(onSignedIn = { route = Route.Discover })
                Route.Discover -> DiscoverScreen(onOpen = { route = Route.Place(it) })
                is Route.Place -> RecordScreen(recordId = r.id, onSignIn = { route = Route.SignIn })
                Route.Saved -> SavedScreen(onOpen = { route = Route.Place(it) }, onSignIn = { route = Route.SignIn })
                Route.Apps -> AppsScreen(onSignIn = { route = Route.SignIn })
                Route.Account -> AccountScreen(onSignedOut = { route = Route.SignIn }, onSignIn = { route = Route.SignIn })
                Route.Language -> SettingsScreen(onLanguageChanged = onLanguageChanged)
            }
        }
    }
}

// Maps server error codes to localized messages.
fun errorMessage(ctx: Context, e: Throwable): String {
    val code = (e as? ApiException)?.code
    return when (code) {
        "INVALID_CODE" -> ctx.getString(R.string.error_invalid_code)
        "CODE_LOCKED" -> ctx.getString(R.string.error_locked)
        "TOO_MANY_REQUESTS" -> ctx.getString(R.string.error_too_many)
        null -> if (e is ApiException) ctx.getString(R.string.error_generic) else ctx.getString(R.string.error_network)
        else -> ctx.getString(R.string.error_generic)
    }
}

@Composable
fun SignInScreen(onSignedIn: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var contact by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var sentTo by remember { mutableStateOf<String?>(null) }
    var devCode by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(Modifier.padding(16.dp).fillMaxSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.signin_title), style = MaterialTheme.typography.headlineMedium)
        OutlinedTextField(
            value = contact, onValueChange = { contact = it },
            label = { Text(stringResource(R.string.signin_contact)) },
            singleLine = true, modifier = Modifier.fillMaxWidth(),
        )
        Button(
            enabled = !busy && contact.isNotBlank(),
            onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        val dev = withContext(Dispatchers.IO) { Api.requestCode(contact) }
                        sentTo = contact; devCode = dev
                    } catch (e: Exception) { error = errorMessage(ctx, e) }
                    busy = false
                }
            },
        ) { Text(stringResource(R.string.signin_send_code)) }

        if (sentTo != null) {
            Text(stringResource(R.string.signin_hint))
            devCode?.let { Text("DEV: $it", style = MaterialTheme.typography.labelLarge) }
            OutlinedTextField(
                value = code, onValueChange = { code = it.filter(Char::isDigit).take(6) },
                label = { Text(stringResource(R.string.signin_code)) },
                singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            Button(
                enabled = !busy && code.length == 6,
                onClick = {
                    busy = true; error = null
                    scope.launch {
                        try {
                            withContext(Dispatchers.IO) { Api.verifyCode(sentTo!!, code) }
                            Session.saveToken(Api.token!!)
                            onSignedIn()
                        } catch (e: Exception) { error = errorMessage(ctx, e) }
                        busy = false
                    }
                },
            ) { Text(stringResource(R.string.signin_submit)) }
        }

        if (busy) CircularProgressIndicator()
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }
}

@Composable
fun DiscoverScreen(onOpen: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var cities by remember { mutableStateOf<List<JSONObjectItem>>(emptyList()) }
    var city by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<JSONObjectItem>>(emptyList()) }
    var cityName by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun search(cityCode: String) {
        busy = true; error = null
        scope.launch {
            try {
                val d = withContext(Dispatchers.IO) { Api.discover(cityCode, query) }
                cityName = d.getJSONObject("filteredCity").getString("name")
                results = d.getJSONArray("items").objects().map { JSONObjectItem(it) }
            } catch (e: Exception) { error = errorMessage(ctx, e) }
            busy = false
        }
    }

    LaunchedEffect(Unit) {
        try {
            val ref = withContext(Dispatchers.IO) { Api.reference() }
            cities = ref.getJSONArray("cities").objects().map { JSONObjectItem(it) }
            val me = withContext(Dispatchers.IO) { if (Api.token != null) Api.me() else null }
            city = me?.optJSONObject("defaultCity")?.getString("code")
                ?: cities.firstOrNull()?.obj?.getString("code") ?: ""
            if (city.isNotBlank()) search(city)
        } catch (e: Exception) { error = errorMessage(ctx, e) }
    }

    Column(Modifier.padding(16.dp).fillMaxSize()) {
        Text(stringResource(R.string.discover_title), style = MaterialTheme.typography.headlineMedium)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query, onValueChange = { query = it }, singleLine = true,
                label = { Text(stringResource(R.string.discover_search)) }, modifier = Modifier.weight(1f),
            )
            Button(onClick = { search(city) }, enabled = !busy && city.isNotBlank()) { Text(stringResource(R.string.discover_search)) }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            cities.forEach { c ->
                val code = c.obj.getString("code")
                FilterChip(selected = city == code,
                    onClick = { city = code; search(code) },
                    label = { Text(c.obj.getString("name")) })
            }
        }
        if (cityName.isNotBlank()) Text(stringResource(R.string.discover_city, cityName))
        if (results.isEmpty() && !busy && error == null && cityName.isNotBlank()) Text(stringResource(R.string.discover_empty))
        Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            results.forEach { r ->
                Card(Modifier.fillMaxWidth().clickable { onOpen(r.obj.getString("recordId")) }) {
                    Column(Modifier.padding(12.dp)) {
                        Text(r.obj.getString("name"), style = MaterialTheme.typography.titleMedium)
                        Text(r.obj.getJSONObject("category").getString("name"), style = MaterialTheme.typography.bodySmall)
                        if (!r.obj.isNull("distanceMetres")) Text("${r.obj.getInt("distanceMetres")} m")
                    }
                }
            }
        }
        if (busy) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally))
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }
}

@Composable
fun SettingsScreen(onLanguageChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    val languages = listOf(
        "en" to "English", "am" to "አማርኛ", "om" to "Afaan Oromoo", "ti" to "ትግርኛ", "so" to "Soomaali",
    )
    Column(Modifier.padding(16.dp).fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.settings_title), style = MaterialTheme.typography.headlineMedium)
        languages.forEach { (tag, name) ->
            OutlinedButton(
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    Session.saveLocale(tag)
                    scope.launch {
                        runCatching { withContext(Dispatchers.IO) { Api.setLocale(tag) } }
                        onLanguageChanged()
                    }
                },
            ) { Text(name) }
        }
    }
}

// Wraps a JSON object so it can be held in Compose state and listed.
class JSONObjectItem(val obj: org.json.JSONObject)
