// REFERENCE ONLY — not built as part of this repo. See android/README.md.
//
// Minimal Android wrapper for Chainway UHF handhelds (C72 / C66 / R6 …).
// Shows the web app in a WebView and bridges the Chainway DeviceAPI to the
// contract in docs/HANDHELD.md (window.RsplNativeRfid / window.__rfidOnTags).
//
// Needs the Chainway DeviceAPI .aar from your Chainway supplier. Class and
// method names below follow DeviceAPI_ver2023+; check them against the SDK
// version you receive.

package com.rspl.assets

import android.annotation.SuppressLint
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import com.rscja.deviceapi.RFIDWithUHFUART
import com.rscja.deviceapi.interfaces.IUHFInventoryCallback
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    // Change to your HTTPS server
    private val appUrl = "https://assets.example.com/"

    // Hardware trigger key codes on Chainway devices — confirm on your model
    private val triggerKeys = setOf(139, 280, 293, 294)

    private lateinit var web: WebView
    private var reader: RFIDWithUHFUART? = null
    @Volatile private var ready = false
    @Volatile private var running = false
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()

    // Reads collected between flushes (EPC → seen); flushed to JS every 150 ms
    private val pending = ConcurrentHashMap.newKeySet<String>()
    private val flushTask = object : Runnable {
        override fun run() {
            if (pending.isNotEmpty()) {
                val batch = JSONArray(pending.toList())
                pending.clear()
                js("window.__rfidOnTags && window.__rfidOnTags($batch)")
            }
            if (running) main.postDelayed(this, 150)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true      // app keeps session + drafts in localStorage
            settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = WebViewClient()
            addJavascriptInterface(Bridge(), "RsplNativeRfid")
        }
        setContentView(web)
        web.loadUrl(appUrl)

        // Reader init is slow — keep it off the UI thread
        io.execute {
            try {
                val r = RFIDWithUHFUART.getInstance()
                ready = r.init(applicationContext)
                if (ready) {
                    r.setInventoryCallback(IUHFInventoryCallback { info ->
                        info?.epc?.takeIf { it.isNotBlank() }?.let { pending.add(it.uppercase()) }
                    })
                    reader = r
                }
            } catch (e: Exception) {
                ready = false
            }
            js("window.__rfidOnState && window.__rfidOnState('${if (ready) "stopped" else "error"}')")
        }
    }

    private fun start() {
        val r = reader ?: return
        if (running) return
        if (r.startInventoryTag()) {
            running = true
            main.post(flushTask)
            js("window.__rfidOnState && window.__rfidOnState('started')")
        }
    }

    private fun stop() {
        val r = reader ?: return
        if (!running) return
        r.stopInventory()
        running = false
        main.postDelayed(flushTask, 150) // final flush
        js("window.__rfidOnState && window.__rfidOnState('stopped')")
    }

    // Hold-to-read with the pistol grip / side trigger
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode in triggerKeys && event.repeatCount == 0) {
            start(); js("window.__rfidOnTrigger && window.__rfidOnTrigger(true)"); return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode in triggerKeys) {
            stop(); js("window.__rfidOnTrigger && window.__rfidOnTrigger(false)"); return true
        }
        return super.onKeyUp(keyCode, event)
    }

    override fun onPause() { stop(); super.onPause() }

    override fun onDestroy() {
        stop()
        reader?.free()
        io.shutdown()
        super.onDestroy()
    }

    private fun js(code: String) = main.post { web.evaluateJavascript(code, null) }

    /** Exposed to the page as window.RsplNativeRfid — see docs/HANDHELD.md */
    inner class Bridge {
        @JavascriptInterface fun isAvailable(): Boolean = ready
        @JavascriptInterface fun startInventory() = main.post { start() }.let { }
        @JavascriptInterface fun stopInventory() = main.post { stop() }.let { }
        @JavascriptInterface fun setPower(dbm: Int) { reader?.setPower(dbm.coerceIn(5, 30)) }
        @JavascriptInterface fun getPower(): Int = reader?.power ?: -1
        /**
         * Write an EPC (hex) to the single tag in front of the reader, then read it back.
         * Called on the JS-bridge thread, so blocking here is fine.
         */
        @JavascriptInterface fun writeEpc(epcHex: String): String {
            fun result(ok: Boolean, epc: String? = null, error: String? = null) =
                JSONObject().put("ok", ok).apply {
                    epc?.let { put("epc", it) }
                    error?.let { put("error", it) }
                }.toString()

            val r = reader ?: return result(false, error = "Reader not ready")
            val want = epcHex.uppercase()
            if (!want.matches(Regex("^[0-9A-F]{4,}$")) || want.length % 4 != 0)
                return result(false, error = "EPC must be hex in whole 16-bit words")
            if (running) { main.post { stop() }; Thread.sleep(200) }
            return try {
                // Default access password; writeDataToEpc also updates the PC word for the new length
                if (!r.writeDataToEpc("00000000", want))
                    return result(false, error = "No tag answered - hold one tag close to the reader")
                val back = r.inventorySingleTag()?.epc?.uppercase()
                if (back != null && back.trimEnd('0') == want.trimEnd('0')) result(true, epc = back)
                else result(false, error = "Write could not be verified (read back ${back ?: "nothing"})")
            } catch (e: Exception) {
                result(false, error = e.message ?: "Write failed")
            }
        }
        @JavascriptInterface fun getInfo(): String =
            """{"vendor":"Chainway","model":"${android.os.Build.MODEL}","ready":$ready}"""
    }
}
