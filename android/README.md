# Android screensaver

Shows the board as the phone's screensaver. It needs no server of ours: the app asks the free data services directly.

1. Download the APK on the phone and open it. Android asks you to allow installs from that app (browser or Files). Turn that off again afterwards if you like.
2. Open **Planes and Scores**, enter an address, and pick sports and teams.
3. Tap **Phone's screensaver setting** and choose Planes and Scores. It normally starts while the phone is charging.

Some phone makers hide or remove the screensaver setting. The board can still be opened with **Preview the board**.

The address is looked up once and not saved. Only the spot, rounded to about a city block, stays on the phone. The board moves by a few pixels every 90 seconds to be kinder to OLED screens, but no bright screen is free of burn-in risk.

Status: built and run on an emulated phone (Android 14) by GitHub Actions. Not tested on a real phone. The APK is signed with a throwaway debug key, so a later build may need the old one uninstalled first.

Build it yourself with JDK 17 and the Android SDK: `./gradlew assembleDebug`.
