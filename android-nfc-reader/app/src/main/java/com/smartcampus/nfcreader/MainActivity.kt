package com.smartcampus.nfcreader

import android.app.PendingIntent
import android.content.SharedPreferences
import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import androidx.security.crypto.EncryptedSharedPreferences.PrefKeyEncryptionScheme
import androidx.security.crypto.EncryptedSharedPreferences.PrefValueEncryptionScheme
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.net.URI
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {
    private val prefsName = "nfc_reader_config"
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        // The board waits up to 10 s for the camera to see the person who scanned,
        // so the answer can take a bit longer than that.
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(25, TimeUnit.SECONDS)
        .build()
    companion object {
        private val executor = Executors.newSingleThreadExecutor()
    }

    private var nfcAdapter: NfcAdapter? = null
    private var lastUid: String? = null
    private var lastScanMillis = 0L

    private lateinit var supabaseUrl: EditText
    private lateinit var supabaseAnonKey: EditText
    private lateinit var readerId: EditText
    private lateinit var readerToken: EditText
    private lateinit var statusText: TextView
    private lateinit var cardUidText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        supabaseUrl = findViewById(R.id.supabaseUrl)
        supabaseAnonKey = findViewById(R.id.supabaseAnonKey)
        readerId = findViewById(R.id.readerId)
        readerToken = findViewById(R.id.readerToken)
        statusText = findViewById(R.id.statusText)
        cardUidText = findViewById(R.id.cardUidText)

        nfcAdapter = NfcAdapter.getDefaultAdapter(this)
        loadConfiguration()

        findViewById<Button>(R.id.saveConfig).setOnClickListener {
            saveConfiguration()
        }

        if (nfcAdapter == null) {
            statusText.text = "This phone does not support NFC"
        } else if (!nfcAdapter!!.isEnabled) {
            statusText.text = "NFC is disabled"
            AlertDialog.Builder(this)
                .setTitle("Enable NFC")
                .setMessage("Enable NFC in Android settings, then return to this app.")
                .setPositiveButton("Open settings") { _, _ ->
                    startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
                }
                .setNegativeButton("Cancel", null)
                .show()
        }

        if (savedInstanceState == null) {
            handleIntent(intent)
        }
    }

    override fun onResume() {
        super.onResume()
        val adapter = nfcAdapter ?: return
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, javaClass).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        adapter.enableForegroundDispatch(this, pendingIntent, null, null)
    }

    override fun onPause() {
        nfcAdapter?.disableForegroundDispatch(this)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent) {
        val tag = intent.getParcelableExtra<Tag>(NfcAdapter.EXTRA_TAG) ?: return
        val uid = tag.id
        if (uid == null || uid.isEmpty()) {
            setStatus("NFC card UID is unavailable", false)
            return
        }

        val normalizedUid = uid.joinToString("") { byte ->
            "%02X".format(byte.toInt() and 0xff)
        }
        val now = SystemClock.elapsedRealtime()
        if (normalizedUid == lastUid && now - lastScanMillis < 2000) {
            return
        }
        lastUid = normalizedUid
        lastScanMillis = now

        cardUidText.text = normalizedUid
        recordScan(normalizedUid)
    }

    private fun loadConfiguration() {
        val prefs = configPreferences()
        supabaseUrl.setText(
            prefs.getString("supabase_url", "https://rymdfyoyeizpxgaxywjl.supabase.co")
        )
        supabaseAnonKey.setText(prefs.getString("supabase_anon_key", ""))
        readerId.setText(prefs.getString("reader_id", "pixel8-nazar"))
        readerToken.setText(prefs.getString("reader_token", ""))
    }

    private fun saveConfiguration() {
        val url = supabaseUrl.text.toString().trim().trimEnd('/')
        val anonKey = supabaseAnonKey.text.toString().trim()
        val id = readerId.text.toString().trim()
        val token = readerToken.text.toString()

        val uri = try {
            URI(url)
        } catch (_: Exception) {
            null
        }
        // HTTPS for Supabase; plain HTTP only for the board gateway on this
        // phone's loopback (adb reverse tcp:8090 tcp:8090), see network_security_config.xml.
        val scheme = uri?.scheme?.lowercase()
        val host = uri?.host?.lowercase()
        val isLocalGateway = scheme == "http" && (host == "127.0.0.1" || host == "localhost")
        if (uri == null || host.isNullOrBlank() || !(scheme == "https" || isLocalGateway)) {
            setStatus("Enter an HTTPS Supabase URL or the board gateway http://127.0.0.1:8090", false)
            return
        }
        if (anonKey.isEmpty() || id.isEmpty() || token.isEmpty()) {
            setStatus("Fill in the anon key, reader ID, and reader secret", false)
            return
        }

        configPreferences().edit()
            .putString("supabase_url", url)
            .putString("supabase_anon_key", anonKey)
            .putString("reader_id", id)
            .putString("reader_token", token)
            .apply()

        setStatus("Configuration saved. Hold a registered card to the phone.", true)
    }

    private fun recordScan(uid: String) {
        val prefs = configPreferences()
        val url = prefs.getString("supabase_url", "")?.trimEnd('/') ?: ""
        val anonKey = prefs.getString("supabase_anon_key", "") ?: ""
        val id = prefs.getString("reader_id", "") ?: ""
        val token = prefs.getString("reader_token", "") ?: ""

        if (url.isEmpty() || anonKey.isEmpty() || id.isEmpty() || token.isEmpty()) {
            setStatus("Save the Supabase and reader configuration first", false)
            return
        }

        setStatus("Card read. Waiting for the board to confirm entry (up to 10 s)...", true)
        val payload = JSONObject()
            .put("card_uid", uid)
            .put("reader_id", id)
            .put("reader_token", token)
            .toString()

        val request = Request.Builder()
            .url("$url/rest/v1/rpc/record_nfc_scan")
            .post(payload.toRequestBody("application/json".toMediaType()))
            .header("apikey", anonKey)
            .header("Authorization", "Bearer $anonKey")
            .build()

        executor.execute {
            try {
                http.newCall(request).execute().use { response ->
                    val body = response.body?.string()?.trim().orEmpty()
                    if (response.isSuccessful) {
                        val json = if (body.isNotEmpty()) JSONObject(body) else JSONObject()
                        val name = json.optString("display_name", "Student")
                        val room = json.optString("board_room", "")
                        val text = if (room.isNotEmpty()) "Entry confirmed by the board ($room): $name"
                                   else "Attendance recorded: $name"
                        runOnUiThread {
                            setStatus(text, true)
                        }
                    } else {
                        val message = extractError(body)
                        runOnUiThread {
                            setStatus("Scan rejected: $message", false)
                        }
                    }
                }
            } catch (error: Exception) {
                runOnUiThread {
                    setStatus("Network error: ${error.message ?: "request failed"}", false)
                }
            }
        }
    }

    private fun extractError(body: String): String {
        if (body.isEmpty()) return "HTTP request failed"
        return try {
            val json = JSONObject(body)
            json.optString("message", json.optString("error", body))
        } catch (_: Exception) {
            body
        }
    }

    private fun setStatus(message: String, success: Boolean) {
        statusText.text = message
        val color = if (success) 0xFF1B5E20.toInt() else 0xFFB71C1C.toInt()
        statusText.setTextColor(color)
    }

    private fun configPreferences(): SharedPreferences {
        val masterKey = MasterKey.Builder(this)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            this,
            prefsName,
            masterKey,
            PrefKeyEncryptionScheme.AES256_SIV,
            PrefValueEncryptionScheme.AES256_GCM
        )
    }
}
