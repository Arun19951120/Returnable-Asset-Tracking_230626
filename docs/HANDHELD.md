# Mobile & handheld RFID guide

The app now works on phones and on Chainway UHF handhelds (C72, C66, R6 and similar Android devices).
There are two ways to connect the handheld's RFID reader:

| | **Keyboard wedge** (works today) | **Native Android app** (groundwork included) |
|---|---|---|
| What runs on the handheld | Chrome, with the app opened or installed to the home screen | A small Android app that shows the web app in a WebView and drives the reader through the Chainway SDK |
| How tags arrive | Chainway's *Keyboard Emulator* types each EPC followed by Enter | The SDK passes reads to `window.__rfidOnTags([...])` |
| Start/stop reading | The handheld's trigger | The trigger, or the **Start reading** button on screen |
| Read power, filters | Set in Keyboard Emulator | Can be controlled from the app (`setPower`) |
| Effort | Configuration only | Build and sign an APK (see `android/`) |

Both routes feed the same scan boxes, so the screens behave identically.

---

## 1. Keyboard-wedge setup (Chainway)

1. **Open the app on the handheld.** Use Chrome and go to your server's address. Then open Chrome's menu → *Add to Home screen* / *Install app*.
   The app then opens full-screen like a normal app.
2. **Configure the Keyboard Emulator** (pre-installed on Chainway devices; menu names vary slightly by firmware):
   - Enable **RFID / UHF**.
   - **Output mode:** *Keyboard* / *Simulate keystrokes*. *Broadcast* is only for the native app.
   - **Data:** *EPC* only. Leave TID and user memory off.
   - **Suffix:** *Enter*. Tab also works. If you can't set a suffix, open the 📱 menu in the app's top bar and tick
     *"Reader sends no Enter after each tag"*.
   - **Read mode:** *Continuous* while the trigger is held. Turn on the emulator's own *filter repeated tags* if it has one.
     The app de-duplicates repeat reads anyway.
   - **Power:** start around 20–25 dBm for counting a stack and lower it if you pick up tags from the next bay.
3. In the app, tap the **📱 icon** in the top bar. Handheld mode turns on by itself on recognised Chainway models
   (*Auto*). You can force it *On* for any other device.

**What handheld mode changes:**

- The scan box keeps its focus, so trigger reads always land in it, and the on-screen keyboard stays hidden.
  Tap ⌨ to type a code by hand.
- Reads are grouped: one trigger pull that reports 50 tags gives one update and one summary message, not 50.
- You get a short beep and vibration for each good read and a different tone for a problem. You can turn this off in the 📱 menu.

## 2. Screens for the handheld

| Screen | What scanning does |
|---|---|
| **Check Out / Check In** | Each read is added to the queue as *Receive* or *Dispatch*, as before. Tags that aren't actionable at the selected location are skipped and counted in one message. **Approve & Process** stays pinned to the bottom of the screen. |
| **Transfer → New Transfer** | Reads tick the matching assets in the list. If a *From* location is set, only assets at that location are ticked. |
| **Stock Count** (new, under *Manage Assets*) | Pick a location (and optionally a project), then sweep with the trigger. It shows *Found*, *Missing*, *Elsewhere* (system says it's at another location) and *Unknown* tags. An unfinished count survives a page reload or reboot. **Finish & save** stores the result in `stock_counts` and the audit log. It does **not** change any asset. **Export CSV** downloads the full list. |
| **Tag Encoding** (new) | Writes and verifies part numbers on tags — see section 3. |
| **Inventory** | Scanning a single tag opens that asset's details. Scanning several selects them in the list view. |

Stock Count is enabled by default for Admin, Manager, Employee, Tier-1 and OEM. For custom roles, turn on
**Stock Count** in *Administration → Roles*.

## 3. Encoding tags with the part number

Each tag stores its asset's **part number** (the UUID printed on the label, e.g. `U546-01`) as text in the EPC.
So any RFID app reading the tag in ASCII mode shows `U546-01`, and in hex it shows `553534362D30310000000000`.
Part numbers up to 12 characters fit a standard 96-bit tag.

Open **Manage Assets → Tag Encoding**. It lists every asset with the EPC it should carry and how many are done.

1. **Select the part number.** Tap it in the list, or scan its printed QR / barcode label (camera button or barcode scanner).
2. **Write the tag.** Use whichever applies:
   - **Native Android app:** tap **Write tag** with one blank tag held against the handheld. The app writes, reads it
     back, and saves it.
   - **Fixed LLRP reader** (Hardware Config → RFID enabled): tap **Write with fixed reader**.
   - **Keyboard-wedge only (today):** copy the EPC shown and write it with Chainway's *UHF* demo app
     (*Read-Write* → bank *EPC* → write the hex). Then come back and pull the trigger.
3. **Verify.** When the tag reads back with the selected part number's EPC, the screen marks it **Encoded** and
   saves the EPC in the asset's RFID Tag field. It then moves to the next unencoded part number (you can turn that off).

Reading a tag on this screen also tells you what's on it: *already holds U546-12*, *not encoded yet*, or *several
tags in range* (keep just one tag near the reader while encoding).

**Export list** downloads every part number with its EPC as CSV. RFID label printers (e.g. Zebra ZT411/ZT610 RFID)
can encode tags while printing labels from this list.

For verification, keep the Keyboard Emulator's output as **EPC in hex**. If you switch it to ASCII output, reads arrive
as `U546-01`; they still match in Check Out, Stock Count and Inventory, but Tag Encoding treats them as label scans.

## 4. Which tags match which asset

A read matches an asset when it equals any of the following. Case, spaces and leading/trailing zero bytes are ignored.

- the asset's **RFID Tag** field (set it in *Inventory → Add / Edit Asset*)
- the asset's **UUID** stored as text in the EPC. For example, `U546-01` → `553534362D30310000000000` (hex), padded to 96 bits.
  This means you can encode tags straight from the UUID without filling in the RFID field.
- the asset's UUID, internal id, BLE tag or name (for QR / barcode / typed input)

## 5. Hosting notes for phones

- **Use HTTPS.** Chrome only allows the camera (QR scanning) and "Install app" on secure origins. On a LAN without a
  certificate you can test with `chrome://flags/#unsafely-treat-insecure-origin-as-secure` on the handheld, but use HTTPS in production.
- The fixed-reader LLRP mode (the *RFID* button) still talks to network readers through the server and is unchanged.

---

## 6. Native Android app — bridge contract

A native wrapper gives on-screen start/stop, power control and reads that keep working even when no text box has focus.
The web app is already listening; the wrapper only has to follow this contract.

**The page calls the wrapper.** Expose an object named `RsplNativeRfid` with `addJavascriptInterface`:

| Method | Purpose |
|---|---|
| `boolean isAvailable()` | `true` once the reader is initialised (the 📱 icon gets a green dot) |
| `void startInventory()` | Start continuous reading |
| `void stopInventory()` | Stop reading. The app also calls this when the user leaves a scan screen. |
| `void setPower(int dbm)` | Optional |
| `int getPower()` | Optional |
| `String getInfo()` | Optional, JSON such as `{"vendor":"Chainway","model":"C72"}` |
| `String writeEpc(String epcHex)` | Optional. Writes the EPC to the single tag in range and returns `{"ok":true,"epc":"…"}` or `{"ok":false,"error":"…"}`. Enables **Write tag** on Tag Encoding. |

**The wrapper calls the page** with `webView.evaluateJavascript(...)`:

| Call | When |
|---|---|
| `window.__rfidOnTags(["E200…","E280…"])` | For each batch of reads. Send every ~100–200 ms; the page de-duplicates. |
| `window.__rfidOnTrigger(true / false)` | Hardware trigger pressed / released, if the wrapper handles the trigger itself |
| `window.__rfidOnState("started" / "stopped" / "error")` | Reader state changes |

The page's side of this lives in `src/lib/rfid.ts` (`installNativeBridge`, `useTagStream`, `useNativeInventory`).
`android/` contains a reference `MainActivity.kt` for the Chainway SDK.
