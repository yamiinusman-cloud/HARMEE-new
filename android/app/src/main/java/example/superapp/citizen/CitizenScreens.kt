package example.superapp.citizen

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import org.json.JSONArray
import org.json.JSONObject

fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }

private val METHOD_FOR = mapOf(
    "profile.name" to "profile.getName",
    "city.default" to "city.getDefault",
    "directory.record" to "directory.getLinkedRecord",
    "location.current" to "location.current",
)

private fun megabytes(bytes: Long): String = String.format("%.1f MB", bytes / 1048576.0)

private fun optText(obj: JSONObject, key: String): String? =
    if (obj.isNull(key)) null else obj.optString(key).takeIf { it.isNotBlank() }

@Composable
fun NeedSignIn(onSignIn: () -> Unit) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.sign_in_needed))
        Button(onClick = onSignIn) { Text(stringResource(R.string.sign_in_button)) }
    }
}

@Composable
fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 12.dp))
}

// ---------- place detail ----------
@Composable
fun RecordScreen(recordId: String, onSignIn: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<JSONObject?>(null) }
    var saved by remember { mutableStateOf(false) }
    var notes by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var noteText by remember { mutableStateOf("") }
    var reportText by remember { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }

    fun load() {
        scope.launch {
            try {
                detail = withContext(Dispatchers.IO) { Api.record(recordId) }
                if (Api.token != null) {
                    saved = withContext(Dispatchers.IO) { Api.favorites().objects().any { it.getString("recordId") == recordId } }
                    notes = withContext(Dispatchers.IO) { Api.notes(recordId).objects() }
                }
            } catch (e: Exception) { message = errorMessage(ctx, e) }
        }
    }
    LaunchedEffect(recordId) { load() }

    val d = detail
    if (d == null) {
        if (message != null) Text(message!!, color = MaterialTheme.colorScheme.error) else CircularProgressIndicator()
        return
    }

    Column(Modifier.padding(16.dp).fillMaxSize().verticalScroll(rememberScrollState())) {
        Text(d.getString("name"), style = MaterialTheme.typography.headlineSmall)
        Text(d.getJSONObject("category").getString("name"), style = MaterialTheme.typography.bodyMedium)
        listOfNotNull(optText(d, "streetAddress"), optText(d, "landmark")).takeIf { it.isNotEmpty() }
            ?.let { Text(it.joinToString(" · ")) }
        val prov = d.getJSONObject("provenance")
        if (prov.getBoolean("isVerified")) {
            Text(stringResource(R.string.verified_on, prov.optString("lastVerifiedAt")))
        } else {
            Text(stringResource(R.string.not_verified))
        }
        if (d.getBoolean("staleWarning")) Text(stringResource(R.string.stale_notice), color = MaterialTheme.colorScheme.error)

        SectionTitle(stringResource(R.string.hours_title))
        d.getJSONArray("openingHours").objects().forEach { h ->
            val line = if (h.getBoolean("isClosed")) "${h.getInt("day")}: —"
                else "${h.getInt("day")}: ${h.getString("opens")}–${h.getString("closes")}"
            Text(line)
        }

        SectionTitle(stringResource(R.string.services_title))
        d.getJSONArray("services").objects().forEach { s -> Text("• " + s.getString("name")) }

        Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = {
                scope.launch {
                    try {
                        val geo = withContext(Dispatchers.IO) { Api.directionsGeo(recordId) }
                        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(geo)))
                    } catch (e: Exception) { message = errorMessage(ctx, e) }
                }
            }) { Text(stringResource(R.string.record_directions)) }

            if (Api.token != null) {
                OutlinedButton(onClick = {
                    scope.launch {
                        try {
                            withContext(Dispatchers.IO) { Api.setFavorite(recordId, !saved) }
                            saved = !saved
                        } catch (e: Exception) { message = errorMessage(ctx, e) }
                    }
                }) { Text(stringResource(if (saved) R.string.record_unsave else R.string.record_save)) }
            }
        }

        if (Api.token == null) {
            NeedSignIn(onSignIn)
        } else {
            SectionTitle(stringResource(R.string.record_notes))
            notes.forEach { n -> Text("• " + n.getString("text")) }
            OutlinedTextField(value = noteText, onValueChange = { noteText = it }, modifier = Modifier.fillMaxWidth(),
                label = { Text(stringResource(R.string.note_empty)) })
            Button(enabled = noteText.isNotBlank(), onClick = {
                scope.launch {
                    try {
                        withContext(Dispatchers.IO) { Api.addNote(recordId, noteText.trim()) }
                        noteText = ""
                        load()
                    } catch (e: Exception) { message = errorMessage(ctx, e) }
                }
            }) { Text(stringResource(R.string.note_add)) }

            SectionTitle(stringResource(R.string.record_report))
            OutlinedTextField(value = reportText, onValueChange = { reportText = it }, modifier = Modifier.fillMaxWidth(),
                label = { Text(stringResource(R.string.report_hint)) })
            Button(enabled = reportText.trim().length >= 10, onClick = {
                scope.launch {
                    try {
                        withContext(Dispatchers.IO) { Api.report(recordId, reportText.trim()) }
                        reportText = ""
                        message = ctx.getString(R.string.report_sent)
                    } catch (e: Exception) { message = errorMessage(ctx, e) }
                }
            }) { Text(stringResource(R.string.report_send)) }
        }

        message?.let { Text(it, modifier = Modifier.padding(top = 8.dp)) }
    }
}

// ---------- saved places and downloads ----------
@Composable
fun SavedScreen(onOpen: (String) -> Unit, onSignIn: () -> Unit) {
    if (Api.token == null) { NeedSignIn(onSignIn); return }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var favorites by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var packages by remember { mutableStateOf<JSONObject?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun load() {
        scope.launch {
            try {
                favorites = withContext(Dispatchers.IO) { Api.favorites().objects() }
                packages = withContext(Dispatchers.IO) { Api.packages() }
            } catch (e: Exception) { message = errorMessage(ctx, e) }
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.padding(16.dp).fillMaxSize().verticalScroll(rememberScrollState())) {
        Text(stringResource(R.string.saved_title), style = MaterialTheme.typography.headlineMedium)
        if (favorites.isEmpty()) Text(stringResource(R.string.saved_empty))
        favorites.forEach { f ->
            Card(Modifier.fillMaxWidth().padding(vertical = 4.dp).clickable { onOpen(f.getString("recordId")) }) {
                Row(Modifier.padding(12.dp).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(f.getString("name"), modifier = Modifier.weight(1f))
                    TextButton(onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { Api.setFavorite(f.getString("recordId"), false) }
                                load()
                            } catch (e: Exception) { message = errorMessage(ctx, e) }
                        }
                    }) { Text(stringResource(R.string.remove)) }
                }
            }
        }

        SectionTitle(stringResource(R.string.packages_title))
        packages?.let { p ->
            Text(stringResource(R.string.storage_used, megabytes(p.getLong("storageUsedBytes")), megabytes(p.getLong("storageCapBytes"))))
            p.getJSONArray("packages").objects().forEach { pk ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(pk.getString("name"), modifier = Modifier.weight(1f))
                    TextButton(onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { Api.deletePackage(pk.getString("packageId")) }
                                load()
                            } catch (e: Exception) { message = errorMessage(ctx, e) }
                        }
                    }) { Text(stringResource(R.string.delete_package)) }
                }
            }
        }

        Button(modifier = Modifier.padding(top = 8.dp), onClick = {
            scope.launch {
                try {
                    val city = withContext(Dispatchers.IO) {
                        Api.me().optJSONObject("defaultCity")?.getString("code")
                    } ?: throw IllegalStateException("no default city")
                    withContext(Dispatchers.IO) { Api.downloadPlaces("Places in $city", city) }
                    load()
                } catch (e: Exception) { message = errorMessage(ctx, e) }
            }
        }) { Text(stringResource(R.string.download_places)) }

        message?.let { Text(it, modifier = Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error) }
    }
}

// ---------- mini-apps ----------
@Composable
fun AppsScreen(onSignIn: () -> Unit) {
    if (Api.token == null) { NeedSignIn(onSignIn); return }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var apps by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var grants by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var tryResult by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    fun load() {
        scope.launch {
            try {
                val me = withContext(Dispatchers.IO) { Api.me() }
                val city = me.optJSONObject("defaultCity")?.getString("code") ?: "CITY_A"
                apps = withContext(Dispatchers.IO) { Api.catalog(city).objects() }
                grants = withContext(Dispatchers.IO) { Api.grants().objects() }
            } catch (e: Exception) { message = errorMessage(ctx, e) }
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.padding(16.dp).fillMaxSize().verticalScroll(rememberScrollState())) {
        Text(stringResource(R.string.apps_title), style = MaterialTheme.typography.headlineMedium)
        if (apps.isEmpty()) Text(stringResource(R.string.apps_empty))
        apps.forEach { app ->
            val appId = app.getString("miniAppId")
            Card(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text(app.getString("displayName"), style = MaterialTheme.typography.titleMedium)
                    optText(app, "shortDescription")?.let { Text(it) }
                    SectionTitle(stringResource(R.string.permissions_title))
                    val perms = app.getJSONArray("permissions")
                    for (i in 0 until perms.length()) {
                        val perm = perms.getString(i)
                        val on = grants.any { it.getString("miniAppId") == appId && it.getString("permissionCode") == perm }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = on, onCheckedChange = { checked ->
                                scope.launch {
                                    try {
                                        withContext(Dispatchers.IO) { Api.setGrant(appId, perm, checked) }
                                        load()
                                    } catch (e: Exception) { message = errorMessage(ctx, e) }
                                }
                            })
                            Text(perm)
                        }
                        val method = METHOD_FOR[perm]
                        if (on && method != null) {
                            TextButton(onClick = {
                                scope.launch {
                                    try {
                                        val r = withContext(Dispatchers.IO) { Api.bridge(appId, method) }
                                        tryResult = r.toString(2)
                                    } catch (e: Exception) { message = errorMessage(ctx, e) }
                                }
                            }) { Text(stringResource(R.string.try_method, method)) }
                        }
                    }
                }
            }
        }
        tryResult?.let { Text(it, modifier = Modifier.padding(top = 8.dp)) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }
}

// ---------- account and privacy ----------
@Composable
fun AccountScreen(onSignedOut: () -> Unit, onSignIn: () -> Unit) {
    if (Api.token == null) { NeedSignIn(onSignIn); return }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var me by remember { mutableStateOf<JSONObject?>(null) }
    var consents by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var cities by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var showDelete by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }

    fun load() {
        scope.launch {
            try {
                me = withContext(Dispatchers.IO) { Api.me() }
                consents = withContext(Dispatchers.IO) { Api.consents().objects() }
                cities = withContext(Dispatchers.IO) { Api.reference().getJSONArray("cities").objects() }
            } catch (e: Exception) { message = errorMessage(ctx, e) }
        }
    }
    LaunchedEffect(Unit) { load() }

    val purposes = listOf(
        "directory_personalization" to R.string.purpose_directory,
        "mini_app_data_sharing" to R.string.purpose_mini_app,
        "notifications" to R.string.purpose_notifications,
        "registration_service_address" to R.string.purpose_registration,
    )

    Column(Modifier.padding(16.dp).fillMaxSize().verticalScroll(rememberScrollState())) {
        Text(stringResource(R.string.account_title), style = MaterialTheme.typography.headlineMedium)
        me?.let { m ->
            Text(m.getString("displayName"), style = MaterialTheme.typography.titleMedium)
            optText(m, "email")?.let { Text(it) }
            optText(m, "phone")?.let { Text(it) }

            SectionTitle(stringResource(R.string.default_city))
            val current = m.optJSONObject("defaultCity")?.getString("code")
            Row(Modifier.padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                cities.forEach { c ->
                    val code = c.getString("code")
                    FilterChip(selected = current == code, onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { Api.setDefaultCity(code) }
                                load()
                            } catch (e: Exception) { message = errorMessage(ctx, e) }
                        }
                    }, label = { Text(c.getString("name")) })
                }
            }
        }

        SectionTitle(stringResource(R.string.consents_title))
        purposes.forEach { (key, labelRes) ->
            val granted = consents.any { it.getString("purpose") == key && it.getString("decision") == "granted" }
            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Switch(checked = granted, onCheckedChange = { on ->
                    scope.launch {
                        try {
                            withContext(Dispatchers.IO) { Api.setConsent(key, on) }
                            load()
                        } catch (e: Exception) { message = errorMessage(ctx, e) }
                    }
                })
                Text(stringResource(labelRes), modifier = Modifier.padding(start = 8.dp))
            }
        }

        OutlinedButton(modifier = Modifier.padding(top = 12.dp), onClick = {
            scope.launch {
                try {
                    withContext(Dispatchers.IO) { Api.requestExport() }
                    message = ctx.getString(R.string.export_sent)
                } catch (e: Exception) { message = errorMessage(ctx, e) }
            }
        }) { Text(stringResource(R.string.export_data)) }

        Button(modifier = Modifier.padding(top = 8.dp), onClick = { showDelete = true }) {
            Text(stringResource(R.string.delete_account))
        }

        if (showDelete) {
            AlertDialog(
                onDismissRequest = { showDelete = false },
                text = { Text(stringResource(R.string.delete_confirm)) },
                confirmButton = {
                    TextButton(onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { Api.deleteAccount(); Api.signOut() }
                                Session.clearToken()
                                onSignedOut()
                            } catch (e: Exception) { message = errorMessage(ctx, e) }
                            showDelete = false
                        }
                    }) { Text(stringResource(R.string.confirm)) }
                },
                dismissButton = {
                    TextButton(onClick = { showDelete = false }) { Text(stringResource(R.string.cancel)) }
                },
            )
        }

        message?.let { Text(it, modifier = Modifier.padding(top = 8.dp)) }
    }
}
