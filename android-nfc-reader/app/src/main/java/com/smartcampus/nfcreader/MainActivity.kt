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
        .readTimeout(10, TimeUnit.SECONDS)
        .callTimeout(10, TimeUnit.SECONDS)
        .build()
    companion object {
        private val executor = Executors.newSingleThreadExecutor()
    }

    private var nfcAdapter: NfcAdapter? = null
    private var lastUid: String? = null
    private var lastScanMillis = 0L

    private lateinit var esp32Url: EditText
    private lateinit var localKey: EditText
    private lateinit var statusText: TextView
    private lateinit var cardUidText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        esp32Url = findViewById(R.id.esp32Url)
        localKey = findViewById(R.id.localKey)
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
        esp32Url.setText(prefs.getString("esp32_url", ""))
        localKey.setText(prefs.getString("local_key", ""))
    }

    private fun saveConfiguration() {
        val url = esp32Url.text.toString().trim().trimEnd('/')
        val key = localKey.text.toString()

        val uri = try {
            URI(url)
        } catch (_: Exception) {
            null
        }
        if (uri == null || uri.scheme?.lowercase() != "http" || !isPrivateAddress(uri.host)) {
            setStatus("Enter the ESP32's local HTTP address from Serial Monitor", false)
            return
        }
        if (key.length < 24) {
            setStatus("Enter the local reader key configured in ESP32 firmware", false)
            return
        }

        configPreferences().edit()
            .putString("esp32_url", url)
            .putString("local_key", key)
            .apply()

        setStatus("ESP32 address saved. Hold a registered card to the phone.", true)
    }

    private fun recordScan(uid: String) {
        val prefs = configPreferences()
        val baseUrl = prefs.getString("esp32_url", "")?.trimEnd('/') ?: ""
        val key = prefs.getString("local_key", "") ?: ""

        if (baseUrl.isEmpty() || key.isEmpty()) {
            setStatus("Save the ESP32 address and local key first", false)
            return
        }

        setStatus("Sending NFC scan...", true)
        val payload = JSONObject()
            .put("card_uid", uid)
            .toString()

        val request = Request.Builder()
            .url("$baseUrl/scan")
            .post(payload.toRequestBody("application/json".toMediaType()))
            .header("X-Reader-Key", key)
            .build()

        executor.execute {
            try {
                http.newCall(request).execute().use { response ->
                    val body = response.body?.string()?.trim().orEmpty()
                    if (response.isSuccessful) {
                        val json = if (body.isNotEmpty()) JSONObject(body) else JSONObject()
                        val name = json.optString("display_name", "Student")
                        runOnUiThread {
                            setStatus("Attendance recorded: $name", true)
                        }
                    } else {
                        val message = extractError(body)
                        runOnUiThread {
                            setStatus("ESP32 rejected scan: $message", false)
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

    private fun isPrivateAddress(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        if (host.endsWith(".local", ignoreCase = true)) return true

        val parts = host.split(".")
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it !in 0..255 }) return false
        return octets[0] == 10 ||
            (octets[0] == 172 && octets[1] in 16..31) ||
            (octets[0] == 192 && octets[1] == 168)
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
