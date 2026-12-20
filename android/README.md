# Android wrapper (reference)

`MainActivity.kt` is a **reference implementation** of the native bridge described in
[`docs/HANDHELD.md`](../docs/HANDHELD.md#6-native-android-app--bridge-contract). It is not a complete Gradle project and
has not been compiled. Treat it as the starting point for the native app.

To turn it into an APK:

1. In Android Studio, create a new *Empty Views Activity* project (package `com.rspl.assets`, min SDK 26).
2. Add the Chainway **DeviceAPI `.aar`** from your Chainway supplier to `app/libs/` and
   `implementation(files("libs/DeviceAPI_xxx.aar"))` in `app/build.gradle`.
3. Replace the generated `MainActivity.kt` with this one and set `appUrl` to your HTTPS server.
4. Add `<uses-permission android:name="android.permission.INTERNET"/>` and `CAMERA` (for QR) to the manifest.
5. Check the SDK calls (`RFIDWithUHFUART.getInstance()`, `init(context)`, `setInventoryCallback`,
   `startInventoryTag`, `stopInventory`, `setPower`, `writeDataToEpc`, `inventorySingleTag`, `free`) and the trigger key codes against your SDK version
   and device model. They change slightly between Chainway releases.

The web app needs no changes. When the wrapper exposes `RsplNativeRfid`, the 📱 icon shows a green dot and scan
screens show **Start reading / Stop**.
